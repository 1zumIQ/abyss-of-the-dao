import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';

const run = promisify(execFile);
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

/** Runs git in the repository; interrupting it or aborting `signal` stops the process. */
function git(repositoryRoot: string, arguments_: readonly string[], signal?: AbortSignal) {
  return portStep((interrupted) => run('git', [...arguments_], {
    cwd: repositoryRoot, timeout: GIT_TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024,
    signal: signal ? AbortSignal.any([signal, interrupted]) : interrupted,
  }));
}

/** Whether git succeeds: a failed check is an answer, not an error. */
function succeeds(command: Effect.Effect<unknown, unknown>): Effect.Effect<boolean> {
  return command.pipe(Effect.as(true), Effect.catch(() => Effect.succeed(false)));
}

function hasCommit(repositoryRoot: string, commit: string, signal?: AbortSignal): Effect.Effect<boolean> {
  return succeeds(git(repositoryRoot, ['cat-file', '-e', `${commit}^{commit}`], signal));
}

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
): Effect.fn.Return<SourceComparison, unknown> {
  for (const commit of [served, candidate]) {
    if (!(yield* hasCommit(repositoryRoot, commit, signal))) {
      return { known: false, reason: `${commit} is not in the local repository; fetch it to compare watched sources` };
    }
  }
  const descends = yield* succeeds(git(repositoryRoot, ['merge-base', '--is-ancestor', served, candidate], signal));
  if (!descends) return { known: false, reason: `${candidate} does not descend from the served ${served}` };
  return yield* git(repositoryRoot, ['diff', '--name-only', '--no-renames', '-z', served, candidate], signal).pipe(
    Effect.map(({ stdout }): SourceComparison => (
      { known: true, watchedChanges: stdout.split('\0').filter((file) => file && watches(paths, file)) }
    )),
    Effect.catch((error) => Effect.succeed<SourceComparison>(
      { known: false, reason: `git could not compare ${served} with ${candidate}: ${(error as Error).message}` },
    )),
  );
});
