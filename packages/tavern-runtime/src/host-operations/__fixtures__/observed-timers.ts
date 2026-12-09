import type { TimerPort } from '@daoyuan/effect-kit/timer-port';
import { createVirtualTimers, type VirtualTimers } from '@daoyuan/effect-kit/testing/virtual-timers';

export type ObservedTimers = VirtualTimers & Readonly<{
  /**
   * Resolves when the code under test arms its next timer. A wait that loops
   * through promises (a poll, a retry) arms each timer only after the previous
   * one ran, so a test awaits this between two `advance` calls instead of
   * flushing microtasks.
   */
  armed: () => Promise<void>;
}>;

/** Virtual timers that also say when the code arms one. */
export function createObservedTimers(startMs = 0): ObservedTimers {
  const virtual = createVirtualTimers(startMs);
  const waiting: (() => void)[] = [];
  const port: TimerPort = {
    ...virtual.port,
    setTimeout: (callback, delayMs) => {
      const handle = virtual.port.setTimeout(callback, delayMs);
      for (const resolve of waiting.splice(0)) resolve();
      return handle;
    },
  };
  return {
    ...virtual,
    port,
    armed: () => new Promise<void>((resolve) => { waiting.push(resolve); }),
  };
}
