import * as Clock from 'effect/Clock';

import { liveRunner, type EffectRunner } from '@daoyuan/effect-kit/run';
import { systemTimers } from '@daoyuan/effect-kit/timer-port';
import { runnerOnTimers } from '@daoyuan/effect-kit/timer-runner';
import type {
  TimeoutCanceller,
  TimeoutScheduler,
} from '@daoyuan/workshop-client/browser/timers';

/** The time options a consumer session accepts. */
export type ConsumerSessionTimeOptions = Readonly<{
  /** Runs the session's deadlines and expiry; tests pass a runner with a virtual clock. */
  runner?: EffectRunner;
  /**
   * @deprecated Pass a `runner`. Without a `runner` it still schedules the
   * session's timers, cancelled with `cancelTimeout` or the platform's own.
   */
  scheduleTimeout?: TimeoutScheduler;
  /** @deprecated See `scheduleTimeout`; alone, it cancels platform timers. */
  cancelTimeout?: TimeoutCanceller;
}>;

/**
 * The runner a session's timers run on: the caller's, else one on the
 * deprecated timers a caller still passes (either one alone is paired with
 * the platform's other half, as before), else the live runner.
 */
export function resolveSessionRunner(options: ConsumerSessionTimeOptions): EffectRunner {
  if (options.runner) return options.runner;
  const { scheduleTimeout, cancelTimeout } = options;
  if (!scheduleTimeout && !cancelTimeout) return liveRunner;
  return runnerOnTimers({
    now: () => performance.now(),
    setTimeout: (callback, delayMs) => (scheduleTimeout ?? systemTimers.setTimeout)(callback, delayMs),
    clearTimeout: (handle) => {
      if (cancelTimeout) cancelTimeout(handle as ReturnType<TimeoutScheduler>);
      else systemTimers.clearTimeout(handle);
    },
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
