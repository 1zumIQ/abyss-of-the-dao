import * as Clock from 'effect/Clock';

import { liveRunner, type EffectRunner } from '@daoyuan/effect-kit/run';

/** The time options a consumer session accepts. */
export type ConsumerSessionTimeOptions = Readonly<{
  /** Runs the session's deadlines and expiry; tests pass a runner with a virtual clock. */
  runner?: EffectRunner;
}>;

/** The runner a session's timers run on: the caller's, else the live runner. */
export function resolveSessionRunner(options: ConsumerSessionTimeOptions): EffectRunner {
  return options.runner ?? liveRunner;
}

/**
 * The wall clock a session compares signed expiry against: the caller's
 * `now`, else the injected runner's Clock, else `Date.now`.
 */
export function resolveSessionNow(
  now: (() => number) | undefined,
  runner: EffectRunner | undefined,
): () => number {
  if (now) return now;
  if (runner === undefined || runner === liveRunner) return Date.now;
  return () => runner.runSync(Clock.currentTimeMillis);
}
