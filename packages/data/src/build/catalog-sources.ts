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

function git(repositoryRoot: string, ...args: string[]): string {
  return execFileSync('git', ['-C', repositoryRoot, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

/** The commit that last changed this content, following byte-identical moves. */
function findSourceFileCommit(pathname: string, repositoryRoot: string): SourceCommit {
  let relativePath = path.relative(repositoryRoot, pathname).replaceAll(path.sep, '/');
  let revision = 'HEAD';
  for (;;) {
    // Skip unrelated commits on this parent chain. --follow cannot track
    // a rename on one merge parent and an edit on another reliably.
    const [commit, parents = '', timestamp] = git(repositoryRoot,
      'log', '-1', '--first-parent', '--no-patch', '--format=%H%x00%P%x00%cI',
      revision, '--', relativePath,
    ).trim().split('\0');
    if (!commit || !timestamp) {
      throw new Error(`No Git history for ${relativePath} at ${revision}`);
    }
    let unchangedParent: string | undefined;
    for (const parent of parents.split(' ').filter(Boolean)) {
      // Compare the whole trees: restricting the diff to the destination
      // would hide a rename's source on this particular merge parent.
      const changes = git(repositoryRoot,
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
}

function sourceCommits(pathnames: readonly string[], repositoryRoot: string): SourceCommit[] {
  // A shallow boundary can look like an input's creation commit.
  if (git(repositoryRoot, 'rev-parse', '--is-shallow-repository').trim() !== 'false') {
    throw new Error('Catalog source history is shallow');
  }
  return pathnames.map(pathname => findSourceFileCommit(pathname, repositoryRoot));
}

export function getGeneratedAtForSourceFiles(pathnames: string[], repositoryRoot = monorepoRoot): Date {
  if (!pathnames.length) throw new Error('At least one source file is required');
  try {
    const commits = sourceCommits(pathnames, repositoryRoot);
    return new Date(Math.max(...commits.map(({ timestamp }) => Date.parse(timestamp))));
  } catch (cause) {
    const epoch = process.env.SOURCE_DATE_EPOCH;
    if (epoch) return getSourceDateEpochTimestamp(epoch);
    throw new Error('Cannot determine deterministic generatedAt. Run in a git checkout with full source history or set SOURCE_DATE_EPOCH.', { cause });
  }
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
  if (!pathnames.length) throw new Error('At least one source file is required');
  let commits: SourceCommit[];
  try {
    commits = sourceCommits(pathnames, repositoryRoot);
  } catch (cause) {
    const inputs = pathnames.map(file => path.relative(repositoryRoot, file)).join(', ');
    throw new Error(`Cannot determine the source commit of ${inputs}. Run in a git checkout with full source history and commit the inputs.`, { cause });
  }
  // Equal commit times order by hash, so the choice never depends on input order.
  const [newest] = [...commits].sort((left, right) => (
    Date.parse(right.timestamp) - Date.parse(left.timestamp)
    || (left.commit < right.commit ? 1 : left.commit > right.commit ? -1 : 0)
  ));
  return newest!.commit;
}
