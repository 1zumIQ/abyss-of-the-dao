import * as Clock from 'effect/Clock';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import type * as Fiber from 'effect/Fiber';

import { reportDefect } from '@daoyuan/effect-kit/defect';
import type { EffectRunner } from '@daoyuan/effect-kit/run';
import type { TimerPort } from '@daoyuan/effect-kit/timer-port';

/**
 * Sleeps for `delay`, and for no delay until a later task, as `setTimeout(0)`
 * did. Effect's clocks treat a zero sleep as a yield (a microtask on the live
 * clock, nothing on `TestClock`); one nanosecond is a real timer instead: the
 * live clock schedules it as `setTimeout(callback, 0)`, ordered with the page's
 * other zero-delay timers, and `TestClock` wakes it only when a test advances.
 */
export function timerSleep(delay: Duration.Input): Effect.Effect<void> {
  const duration = Duration.fromInputUnsafe(delay);
  return Effect.sleep(Duration.toMillis(duration) > 0 ? duration : Duration.nanos(1n));
}

/**
 * The runner's clock as a `TimerPort`, for an Effect-free module that an
 * Effect owner drives. One clock then moves every timer of the owner, so a
 * test runner's virtual time reaches the Effect-free part too. `now` is monotonic, like `performance.now()`,
 * and a zero delay waits for a later task, like `setTimeout(callback, 0)`.
 */
export function runnerTimers(runner: EffectRunner): TimerPort {
  return {
    now: () => Number(runner.runSync(Clock.monotonicTimeNanos)) / 1_000_000,
    setTimeout: (callback, delayMs) => {
      const fiber = runner.runFork(timerSleep(Duration.millis(Number.isFinite(delayMs) ? Math.max(0, delayMs) : 0)));
      fiber.addObserver((exit) => {
        if (!Exit.isSuccess(exit)) return;
        try {
          callback();
        } catch (error) {
          reportDefect(error);
        }
      });
      return fiber;
    },
    clearTimeout: (handle) => {
      (handle as Fiber.Fiber<void>).interruptUnsafe();
    },
  };
}
