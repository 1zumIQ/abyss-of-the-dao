import * as Clock from 'effect/Clock';

import { liveRunner, type EffectRunner } from '@daoyuan/effect-kit/run';
import { runnerOnTimers } from '@daoyuan/effect-kit/timer-runner';
import type {
  TimeoutCanceller,
  TimeoutScheduler,
} from '@daoyuan/workshop-client/browser/timers';

/** The time options a consumer session accepts. */
export type ConsumerSessionTimeOptions = Readonly<{
  /** Runs the session's deadlines and expiry; tests pass a runner with a virtual clock. */
  runner?: EffectRunner;
  /** @deprecated Pass a `runner`. Given with `cancelTimeout` and no `runner`, it still runs the session's timers. */
  scheduleTimeout?: TimeoutScheduler;
  /** @deprecated See `scheduleTimeout`. */
  cancelTimeout?: TimeoutCanceller;
}>;

/**
 * The runner a session's timers run on: the caller's, else one on the
 * deprecated timers a caller still passes, else the live runner.
 */
export function resolveSessionRunner(options: ConsumerSessionTimeOptions): EffectRunner {
  if (options.runner) return options.runner;
  const { scheduleTimeout, cancelTimeout } = options;
  if (!scheduleTimeout || !cancelTimeout) return liveRunner;
  return runnerOnTimers({
    now: () => performance.now(),
    setTimeout: (callback, delayMs) => scheduleTimeout(callback, delayMs),
    clearTimeout: (handle) => { cancelTimeout(handle as ReturnType<TimeoutScheduler>); },
  });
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
