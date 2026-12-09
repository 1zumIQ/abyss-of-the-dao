import * as Clock from 'effect/Clock';
import * as Duration from 'effect/Duration';
import * as Exit from 'effect/Exit';
import type * as Fiber from 'effect/Fiber';

import type { EffectRunner } from '@daoyuan/effect-kit/run';
import type { TimerPort } from '@daoyuan/effect-kit/timer-port';

import { reportDefect, timerSleep } from './session-lifetime';

/**
 * The runner's clock as a `TimerPort`, for the Effect-free host-operations
 * kernel the runtime drives (controller, adapter and owner bridge deadlines).
 * One clock then moves every timer of the runtime, so a test runner's virtual
 * time reaches the kernel too. `now` is monotonic, like `performance.now()`,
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
