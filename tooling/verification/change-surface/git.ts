import { execFileSync } from 'node:child_process';
import path from 'node:path';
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

export function revisionExists(repository: GitRepository, revision: string): boolean {
  try {
    git(repository, ['rev-parse', '--verify', '--quiet', `${revision}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

export function mergeBase(repository: GitRepository, left: string, right: string): string {
  return gitText(repository, ['merge-base', left, right]);
}

export function shortRevision(repository: GitRepository, revision: string): string {
  return gitText(repository, ['rev-parse', '--short', revision]);
}

/** Files that differ between two revisions, without the working tree. */
export function changedFilesBetween(
  repository: GitRepository,
  base: string,
  head: string,
): ChangedFile[] {
  const paths = gitText(repository, ['diff', '--name-only', base, head])
    .split('\n')
    .filter(Boolean);
  const entryMapChanged = entryMapChanges(repository, paths.filter(isPackageManifest)
    .map((filePath) => ({ before: `${base}:${filePath}`, after: `${head}:${filePath}`, filePath })));
  return paths.map((filePath) => (
    entryMapChanged.has(filePath) ? { path: filePath, entryMapChanged: true } : { path: filePath }
  ));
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
    return '';
  }
}

/** Reads several `<revision>:<path>` objects in one `git cat-file --batch` call. */
function readObjects(repository: GitRepository, names: readonly string[]): (string | null)[] {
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
