import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const GIT_TIMEOUT_MS = 15_000;

/** A Workers Build trigger's build watch paths. */
export type WatchPaths = Readonly<{ includes: readonly string[]; excludes: readonly string[] }>;

function pattern(rule: string): RegExp {
  const escaped = rule.split(/\*+/u).map((part) => part.replace(/[.+?^${}()|[\]\\]/gu, '\\$&'));
  return new RegExp(`^${escaped.join('.*')}$`, 'u');
}

/**
 * Whether a changed path makes the trigger build, by Cloudflare's rules:
 * excludes are applied first, a `*` matches any characters including `/`,
 * and a rule without one matches that exact path. Empty includes are the
 * provider's default of every path.
 */
export function watches(paths: WatchPaths, file: string): boolean {
  if (paths.excludes.some((rule) => pattern(rule).test(file))) return false;
  const includes = paths.includes.length ? paths.includes : ['*'];
  return includes.some((rule) => pattern(rule).test(file));
}

export type SourceComparison =
  | Readonly<{ known: true; watchedChanges: readonly string[] }>
  | Readonly<{ known: false; reason: string }>;

async function git(repositoryRoot: string, arguments_: readonly string[], signal?: AbortSignal) {
  return run('git', [...arguments_], { cwd: repositoryRoot, timeout: GIT_TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024, ...(signal ? { signal } : {}) });
}

async function hasCommit(repositoryRoot: string, commit: string, signal?: AbortSignal): Promise<boolean> {
  return git(repositoryRoot, ['cat-file', '-e', `${commit}^{commit}`], signal).then(() => true, () => false);
}

/**
 * The watched paths that differ between a served commit and a candidate that
 * descends from it, read from the local repository only (it never fetches).
 * Renames count as both of their paths. A git failure leaves the comparison
 * unknown rather than failing the caller.
 */
export async function compareWatchedSources(
  repositoryRoot: string,
  served: string,
  candidate: string,
  paths: WatchPaths,
  signal?: AbortSignal,
): Promise<SourceComparison> {
  for (const commit of [served, candidate]) {
    if (!(await hasCommit(repositoryRoot, commit, signal))) {
      return { known: false, reason: `${commit} is not in the local repository; fetch it to compare watched sources` };
    }
  }
  const descends = await git(repositoryRoot, ['merge-base', '--is-ancestor', served, candidate], signal).then(() => true, () => false);
  if (!descends) return { known: false, reason: `${candidate} does not descend from the served ${served}` };
  try {
    const { stdout } = await git(repositoryRoot, ['diff', '--name-only', '--no-renames', '-z', served, candidate], signal);
    return { known: true, watchedChanges: stdout.split('\0').filter((file) => file && watches(paths, file)) };
  } catch (error) {
    return { known: false, reason: `git could not compare ${served} with ${candidate}: ${(error as Error).message}` };
  }
}
