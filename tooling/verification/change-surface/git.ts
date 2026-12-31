import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { listRepositoryFiles } from '../path-inventory.ts';
import type { ChangedFile } from './classify.ts';
import type { CommitRecord } from './report.ts';

const maxBuffer = 256 * 1024 * 1024;

export type GitRepository = {
  root: string;
};

function git(repository: GitRepository, args: readonly string[], input?: string): Buffer {
  return execFileSync('git', ['-c', 'core.quotePath=false', ...args], {
    cwd: repository.root,
    input,
    maxBuffer,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

function gitText(repository: GitRepository, args: readonly string[]): string {
  return git(repository, args).toString('utf8').trim();
}

/** A PR's merge tree can include base changes newer than the event's base SHA. */
export function verificationCheckout(repository: GitRepository, env: NodeJS.ProcessEnv) {
  const [revision, base, head] = gitText(repository, ['rev-list', '--parents', '-1', 'HEAD']).split(' ');
  if (env.GITHUB_SHA && revision !== env.GITHUB_SHA) {
    throw new Error(`Checked out ${revision}, expected workflow revision ${env.GITHUB_SHA}.`);
  }
  // The tree identifies what a run tested, whichever commit later carries it.
  const tree = gitText(repository, ['rev-parse', `${revision}^{tree}`]);
  if (env.GITHUB_EVENT_NAME !== 'pull_request') return { revision, tree, base: env.PR_BASE };
  if (!head || head !== env.PR_HEAD) {
    throw new Error(`Merge ${revision} has second parent ${head ?? 'missing'}, expected PR head ${env.PR_HEAD}.`);
  }
  return { revision, tree, base };
}

/** Asks git a question whose exit code 1 means no; any other failure is git's own. */
function gitConfirms(repository: GitRepository, args: readonly string[]): boolean {
  try {
    git(repository, args);
    return true;
  } catch (error) {
    if ((error as { status?: unknown }).status === 1) return false;
    throw error;
  }
}

function revisionExists(repository: GitRepository, revision: string): boolean {
  return gitConfirms(repository, ['rev-parse', '--verify', '--quiet', `${revision}^{commit}`]);
}

/** The local `dev-cf`, or `origin/dev-cf` in checkouts without it, such as CI and fresh clones. */
export function trunk(repository: GitRepository): string {
  const found = ['dev-cf', 'origin/dev-cf'].find((revision) => revisionExists(repository, revision));
  if (found === undefined) {
    throw new Error('Neither dev-cf nor origin/dev-cf exists; run `git fetch origin dev-cf:refs/remotes/origin/dev-cf`.');
  }
  return found;
}

export function mergeBase(repository: GitRepository, left: string, right: string): string {
  return gitText(repository, ['merge-base', left, right]);
}

function isAncestor(repository: GitRepository, ancestor: string, descendant: string): boolean {
  return gitConfirms(repository, ['merge-base', '--is-ancestor', ancestor, descendant]);
}

/**
 * The newest trunk commit `head` contains: its merge base with the local
 * `dev-cf` or with `origin/dev-cf`, whichever descends from the other. A
 * linked worktree's local `dev-cf` often trails the remote one its branch
 * was cut from, and a local merge can lead it. The local one decides when
 * the two have diverged.
 */
export function trunkBase(repository: GitRepository, head: string): string {
  const bases = ['dev-cf', 'origin/dev-cf']
    .filter((revision) => revisionExists(repository, revision))
    .map((revision) => mergeBase(repository, revision, head));
  if (bases.length === 0) return mergeBase(repository, trunk(repository), head);
  const [local, remote] = bases;
  return remote !== undefined && isAncestor(repository, local, remote) ? remote : local;
}

export function shortRevision(repository: GitRepository, revision: string): string {
  return gitText(repository, ['rev-parse', '--short', revision]);
}

/**
 * Files that differ between two revisions, without the working tree. A
 * renamed file is one file that records its previous path.
 */
export function changedFilesBetween(
  repository: GitRepository,
  base: string,
  head: string,
): ChangedFile[] {
  const fields = git(repository, ['diff', '--name-status', '--find-renames', '-z', base, head])
    .toString('utf8')
    .split('\0');
  const files: ChangedFile[] = [];
  for (let index = 0; index < fields.length - 1;) {
    const status = fields[index];
    // Renames and copies list a source and a destination; a copy's source is unchanged.
    const paired = status.startsWith('R') || status.startsWith('C');
    const filePath = fields[index + (paired ? 2 : 1)];
    files.push(status.startsWith('R') ? { path: filePath, previousPath: fields[index + 1] } : { path: filePath });
    index += paired ? 3 : 2;
  }
  const entryMapChanged = entryMapChanges(repository, files.map(({ path: filePath }) => filePath)
    .filter(isPackageManifest)
    .map((filePath) => ({ before: `${base}:${filePath}`, after: `${head}:${filePath}`, filePath })));
  return files.map((file) => (entryMapChanged.has(file.path) ? { ...file, entryMapChanged: true } : file));
}

/**
 * Paths that differ between `base` and the working tree, as Turbo's
 * `[<base>]` filter compares them: committed, staged, unstaged and untracked
 * changes, a deleted file included and a renamed file as both of its paths.
 */
export function changedPathsSince(repository: GitRepository, base: string): string[] {
  const list = (args: readonly string[]) => git(repository, args).toString('utf8').split('\0').filter(Boolean);
  return [...new Set([
    ...list(['diff', '--name-only', '--no-renames', '-z', base]),
    ...list(['ls-files', '-z', '--others', '--exclude-standard']),
  ])].sort();
}

/**
 * Whether a path was added or removed between `base` and the working tree,
 * compared as {@link changedPathsSince} compares them: a rename removes one
 * path and adds another, and an untracked file is new.
 */
export function pathListChangedSince(repository: GitRepository, base: string): boolean {
  return git(repository, ['diff', '--name-only', '--no-renames', '--diff-filter=AD', '-z', base]).length > 0
    || git(repository, ['ls-files', '-z', '--others', '--exclude-standard']).length > 0;
}

/** First-parent merges reachable from `ref` and committed in the window, oldest first. */
export function firstParentMerges(
  repository: GitRepository,
  { ref, since, until }: { ref: string; since: string; until: string },
): { sha: string; parents: readonly string[]; subject: string }[] {
  const separator = '\u001f';
  return gitText(repository, [
    'log',
    '--first-parent',
    '--merges',
    '--reverse',
    `--since=${since}`,
    `--until=${until}`,
    `--format=%H${separator}%P${separator}%s`,
    ref,
  ])
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [sha, parents, subject] = line.split(separator);
      return { sha, parents: parents.split(' '), subject };
    });
}

/**
 * The files of `revision`, or of the working tree when it is null: tracked
 * and untracked files that are not ignored, without deleted ones.
 */
export function listFiles(repository: GitRepository, revision: string | null): string[] {
  if (revision === null) return listRepositoryFiles(repository.root);
  return git(repository, ['ls-tree', '-r', '-z', '--name-only', revision]).toString('utf8').split('\0').filter(Boolean);
}

/** File contents at `revision`, or in the working tree when it is null; null when missing. */
export function readFiles(
  repository: GitRepository,
  revision: string | null,
  filePaths: readonly string[],
): (string | null)[] {
  if (revision !== null) return readObjects(repository, filePaths.map((filePath) => `${revision}:${filePath}`));
  return filePaths.map((filePath) => {
    try {
      return readFileSync(path.join(repository.root, filePath), 'utf8');
    } catch (error) {
      // A deleted path, or one that is now a directory or below a file, holds no file.
      if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) return null;
      throw error;
    }
  });
}

/** Non-merge commits reachable from `ref` in the window, newest first. */
export function commitsInWindow(
  repository: GitRepository,
  { ref, since, until }: { ref: string; since: string; until: string },
): CommitRecord[] {
  return readCommits(repository, ['--no-merges', `--since=${since}`, `--until=${until}`, ref]);
}

/**
 * Commits reachable from `head` but not from `base`, oldest first. A merge
 * lists no files of its own: the commits it brings in are listed instead.
 */
export function commitsInRange(
  repository: GitRepository,
  base: string,
  head: string,
): CommitRecord[] {
  return readCommits(repository, ['--reverse', `${base}..${head}`]);
}

/** The commits a merge brings in that neither its first parent nor `base` has. */
export function commitsBroughtIn(
  repository: GitRepository,
  merge: CommitRecord,
  base: string,
): number {
  const [first, ...merged] = merge.parents;
  return Number(gitText(repository, ['rev-list', '--count', ...merged, `^${first}`, `^${base}`]));
}

function readCommits(repository: GitRepository, logArgs: readonly string[]): CommitRecord[] {
  const marker = '\u001e';
  const separator = '\u001f';
  const output = gitText(repository, [
    'log',
    `--format=${marker}%H${separator}%P${separator}%s`,
    '--name-only',
    ...logArgs,
  ]);
  const commits = output
    .split(marker)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      const [header, ...paths] = block.split('\n').filter(Boolean);
      const [sha, parents, subject] = header.split(separator);
      return { sha, parents: parents.split(' ').filter(Boolean), subject, paths };
    });

  const manifestChanges = commits.flatMap(({ sha, paths }) => paths
    .filter(isPackageManifest)
    .map((filePath) => ({
      before: `${sha}^:${filePath}`,
      after: `${sha}:${filePath}`,
      filePath: `${sha}\0${filePath}`,
    })));
  const entryMapChanged = entryMapChanges(repository, manifestChanges);
  return commits.map(({ sha, parents, subject, paths }) => ({
    sha,
    parents,
    subject,
    files: paths.map((filePath) => (
      entryMapChanged.has(`${sha}\0${filePath}`)
        ? { path: filePath, entryMapChanged: true }
        : { path: filePath }
    )),
  }));
}

function isPackageManifest(filePath: string): boolean {
  return path.posix.basename(filePath) === 'package.json';
}

/**
 * Returns the keys of the manifests whose `exports` or `imports` map differs
 * between the two object names. A missing or unparsable side counts as a
 * change only when the other side declares one of those maps.
 */
function entryMapChanges(
  repository: GitRepository,
  changes: readonly { before: string; after: string; filePath: string }[],
): Set<string> {
  if (changes.length === 0) return new Set();
  const objects = readObjects(repository, changes.flatMap(({ before, after }) => [before, after]));
  const changed = new Set<string>();
  changes.forEach(({ filePath }, index) => {
    const before = entryMaps(objects[index * 2]);
    const after = entryMaps(objects[index * 2 + 1]);
    if (before !== after) changed.add(filePath);
  });
  return changed;
}

function entryMaps(content: string | null): string {
  if (content === null) return '';
  try {
    const manifest = JSON.parse(content) as { exports?: unknown; imports?: unknown };
    if (manifest.exports === undefined && manifest.imports === undefined) return '';
    return JSON.stringify([manifest.exports ?? null, manifest.imports ?? null]);
  } catch {
    // A manifest that is not JSON declares no entries.
    return '';
  }
}

/** Reads several `<revision>:<path>` objects in one `git cat-file --batch` call. */
function readObjects(repository: GitRepository, names: readonly string[]): (string | null)[] {
  if (names.length === 0) return [];
  const output = git(repository, ['cat-file', '--batch'], `${names.join('\n')}\n`);
  const contents: (string | null)[] = [];
  let offset = 0;
  for (let index = 0; index < names.length; index += 1) {
    const headerEnd = output.indexOf(0x0a, offset);
    const header = output.subarray(offset, headerEnd).toString('utf8');
    offset = headerEnd + 1;
    if (header.endsWith(' missing') || header.endsWith(' ambiguous')) {
      contents.push(null);
      continue;
    }
    const size = Number(header.split(' ').at(-1));
    contents.push(output.subarray(offset, offset + size).toString('utf8'));
    offset += size + 1;
  }
  return contents;
}
