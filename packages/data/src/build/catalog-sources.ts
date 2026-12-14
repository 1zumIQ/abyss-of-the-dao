import { execFileSync } from 'node:child_process';
import path from 'node:path';

import {
  getCatalogVersionRegistration,
  type ConcreteVersionKey,
} from '@daoyuan/content/versioning';
import { catalogDataPackageRoot, monorepoRoot } from '@daoyuan/data/paths';

import { loadExtractionConfig, type CompiledExtractionConfig } from '@daoyuan/data/extraction-config';

/**
 * Registered catalog source inputs and their Git provenance: the commit that
 * last changed an input's content, which dates generated artifacts and names
 * the source revision of builtin Wiki Datasets.
 */

export function getSourcePathForVersion(version: ConcreteVersionKey): string {
  const { sourceFile } = getCatalogVersionRegistration(version);
  return path.join(catalogDataPackageRoot, sourceFile);
}

export function getImagesPathForVersion(version: ConcreteVersionKey): string {
  return path.join(catalogDataPackageRoot, 'data', 'catalog', 'versions', version, 'images.json');
}

/** The inputs one version's own content comes from: its card and, when it reads one, its images snapshot. */
export function catalogVersionSourceInputs(version: ConcreteVersionKey): string[] {
  return sourceInputsForExtraction(version, loadExtractionConfig(version));
}

export function sourceInputsForExtraction(
  version: ConcreteVersionKey,
  { imageDiscovery }: CompiledExtractionConfig,
): string[] {
  return [
    getSourcePathForVersion(version),
    ...(imageDiscovery === 'images-json'
      ? [getImagesPathForVersion(version)]
      : []),
  ];
}

function getSourceDateEpochTimestamp(sourceDateEpoch: string): Date {
  if (!/^\d+$/.test(sourceDateEpoch)) {
    throw new Error('SOURCE_DATE_EPOCH must be a non-negative integer epoch timestamp');
  }

  const timestamp = new Date(Number(sourceDateEpoch) * 1000);
  if (!Number.isFinite(timestamp.getTime())) {
    throw new Error('SOURCE_DATE_EPOCH must be a valid epoch timestamp');
  }
  return timestamp;
}

type SourceCommit = Readonly<{ commit: string; timestamp: string }>;

/** The commit that last changed this content, following byte-identical moves. */
function findSourceFileCommit(pathname: string, repositoryRoot: string): SourceCommit | undefined {
  const git = (...args: string[]) => execFileSync('git', ['-C', repositoryRoot, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  let relativePath = path.relative(repositoryRoot, pathname).replaceAll(path.sep, '/');
  let revision = 'HEAD';
  try {
    for (;;) {
      // Skip unrelated commits on this parent chain. --follow cannot track
      // a rename on one merge parent and an edit on another reliably.
      const [commit, parents = '', timestamp] = git(
        'log', '-1', '--first-parent', '--no-patch', '--format=%H%x00%P%x00%cI',
        revision, '--', relativePath,
      ).trim().split('\0');
      if (!commit || !timestamp) return undefined;

      let unchangedParent: string | undefined;
      for (const parent of parents.split(' ').filter(Boolean)) {
        // Compare the whole trees: restricting the diff to the destination
        // would hide a rename's source on this particular merge parent.
        const changes = git(
          'diff-tree', '-r', '--no-commit-id', '--name-status', '-z',
          '--find-renames=100%', parent, commit,
        ).split('\0');
        let parentPath: string | undefined = relativePath;
        for (let index = 0; index < changes.length - 1;) {
          const status = changes[index++]!;
          const from = changes[index++]!;
          const to = status.startsWith('R') ? changes[index++]! : from;
          if (to === relativePath) {
            parentPath = status === 'R100' ? from : undefined;
            break;
          }
        }
        if (parentPath !== undefined) {
          unchangedParent = parent;
          relativePath = parentPath;
          break;
        }
      }
      // New content differs from every parent; unchanged content inherits
      // its parent's history, even when it arrived under another path.
      if (unchangedParent === undefined) return { commit, timestamp };
      revision = unchangedParent;
    }
  } catch {
    // Missing history uses the explicit epoch fallback below.
    return undefined;
  }
}

function hasCompleteGitHistory(repositoryRoot: string): boolean {
  try {
    return execFileSync('git', ['-C', repositoryRoot, 'rev-parse', '--is-shallow-repository'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim() === 'false';
  } catch {
    return false;
  }
}

function* findSourceCommits(pathnames: readonly string[], repositoryRoot: string): Generator<SourceCommit | undefined> {
  if (pathnames.length === 0) {
    throw new Error('At least one source file is required');
  }
  // A shallow boundary can look like an input's creation commit. Never use
  // that checkout-dependent commit as source provenance.
  const hasHistory = hasCompleteGitHistory(repositoryRoot);
  for (const pathname of pathnames) {
    yield hasHistory ? findSourceFileCommit(pathname, repositoryRoot) : undefined;
  }
}

function missingSourcePaths(
  pathnames: readonly string[],
  commits: readonly (SourceCommit | undefined)[],
  repositoryRoot: string,
): string {
  return pathnames
    .filter((_, index) => !commits[index])
    .map((pathname) => path.relative(repositoryRoot, pathname))
    .join(', ');
}

export function getGeneratedAtForSourceFiles(pathnames: string[], repositoryRoot = monorepoRoot): Date {
  const epoch = process.env.SOURCE_DATE_EPOCH;
  const commits = [];
  for (const commit of findSourceCommits(pathnames, repositoryRoot)) {
    // Full source history takes precedence. Once an input lacks history the
    // fallback is final and the remaining inputs need no Git subprocesses.
    if (!commit && epoch) return getSourceDateEpochTimestamp(epoch);
    commits.push(commit);
  }
  if (commits.every((commit): commit is SourceCommit => Boolean(commit))) {
    return new Date(Math.max(...commits.map(({ timestamp }) => Date.parse(timestamp))));
  }

  throw new Error(
    `Cannot determine deterministic generatedAt for ${missingSourcePaths(pathnames, commits, repositoryRoot)}. Run in a git checkout with full source history or set SOURCE_DATE_EPOCH.`,
  );
}

/**
 * The newest commit that changed any of these inputs' content: unchanged
 * inputs keep their revision across unrelated commits and package moves.
 * Unlike a timestamp it has no epoch fallback, so it requires full history.
 */
export function getSourceCommitForSourceFiles(
  pathnames: readonly string[],
  repositoryRoot = monorepoRoot,
): string {
  const commits = [...findSourceCommits(pathnames, repositoryRoot)];
  if (!commits.every((commit): commit is SourceCommit => Boolean(commit))) {
    throw new Error(
      `Cannot determine the source commit of ${missingSourcePaths(pathnames, commits, repositoryRoot)}. Run in a git checkout with full source history and commit the inputs.`,
    );
  }
  // Equal commit times order by hash, so the choice never depends on input order.
  const [newest] = [...commits].sort((left, right) => (
    Date.parse(right.timestamp) - Date.parse(left.timestamp)
    || (left.commit < right.commit ? 1 : left.commit > right.commit ? -1 : 0)
  ));
  return newest!.commit;
}
