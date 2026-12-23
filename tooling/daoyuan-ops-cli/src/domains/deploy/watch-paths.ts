import { captureCommand, type CommandFailed } from '@daoyuan/cli/command';
import * as Effect from 'effect/Effect';

const GIT_TIMEOUT_MS = 15_000;

/** A Workers Build trigger's build watch paths. */
export type WatchPaths = Readonly<{ includes: readonly string[]; excludes: readonly string[] }>;

function pattern(rule: string): RegExp {
  const escaped = rule.split(/\*+/u).map((part) => part.replace(/[.+?^${}()|[\]\\]/gu, '\\$&'));
  return new RegExp(`^${escaped.join('.*')}$`, 'u');
}

/** The include rules in effect: empty ones are the provider's default of every path. */
export function effectiveIncludes(paths: WatchPaths): readonly string[] {
  return paths.includes.length ? paths.includes : ['*'];
}

/**
 * Whether a changed path makes the trigger build, by Cloudflare's rules:
 * excludes are applied first, a `*` matches any characters including `/`,
 * and a rule without one matches that exact path.
 */
export function watches(paths: WatchPaths, file: string): boolean {
  if (paths.excludes.some((rule) => pattern(rule).test(file))) return false;
  return effectiveIncludes(paths).some((rule) => pattern(rule).test(file));
}

export type SourceComparison =
  | Readonly<{ known: true; watchedChanges: readonly string[] }>
  | Readonly<{ known: false; reason: string }>;

/**
 * The watched paths that differ between a served commit and a candidate that
 * descends from it, read from the local repository only (it never fetches).
 * Renames count as both of their paths. A git failure leaves the comparison
 * unknown rather than failing the caller.
 */
export const compareWatchedSources = Effect.fn('ops-cli.deploy.compare-watched-sources')(function* (
  repositoryRoot: string,
  served: string,
  candidate: string,
  paths: WatchPaths,
  signal?: AbortSignal,
): Effect.fn.Return<SourceComparison> {
  const git = (...arguments_: readonly string[]) => captureCommand('git', arguments_, {
    cwd: repositoryRoot, environment: process.env, timeoutMs: GIT_TIMEOUT_MS, signal,
  });
  /** Runs a git check whose exit code `no` is an answer; any other failure is git's own. */
  const answers = (no: number, ...arguments_: readonly string[]) => git(...arguments_).pipe(
    Effect.as(true),
    Effect.catchIf(({ end }) => end.reason === 'exited' && end.exitCode === no, () => Effect.succeed(false)),
  );
  return yield* Effect.gen(function* (): Effect.fn.Return<SourceComparison, CommandFailed> {
    for (const commit of [served, candidate]) {
      if (!(yield* answers(128, 'cat-file', '-e', `${commit}^{commit}`))) {
        return { known: false, reason: `${commit} is not in the local repository; fetch it to compare watched sources` };
      }
    }
    if (!(yield* answers(1, 'merge-base', '--is-ancestor', served, candidate))) {
      return { known: false, reason: `${candidate} does not descend from the served ${served}` };
    }
    const changed = yield* git('diff', '--name-only', '--no-renames', '-z', served, candidate);
    return { known: true, watchedChanges: changed.split('\0').filter((file) => file && watches(paths, file)) };
  }).pipe(Effect.catch(({ message }) => Effect.succeed<SourceComparison>(
    { known: false, reason: `git could not compare ${served} with ${candidate}: ${message}` },
  )));
});
