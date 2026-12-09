import type { TimerHandle, TimerPort } from '@daoyuan/effect-kit/timer-port';
import { createVirtualTimers, type VirtualTimers } from '@daoyuan/effect-kit/testing/virtual-timers';

export type ObservedTimers = VirtualTimers & Readonly<{
  /**
   * Resolves when the code under test arms its next timer. A wait that loops
   * through promises (a poll, a retry) arms each timer only after the previous
   * one ran, so a test awaits this between two `advance` calls instead of
   * flushing microtasks. Given `delayMs`, it resolves once a timer of that
   * delay is pending, at once if one already is, so other timers armed on the
   * way (such as a deadline) do not count.
   */
  armed: (delayMs?: number) => Promise<void>;
}>;

/** Virtual timers that also say when the code arms one. */
export function createObservedTimers(startMs = 0): ObservedTimers {
  const virtual = createVirtualTimers(startMs);
  const delays = new Map<TimerHandle, number>();
  let waiting: { delayMs: number | undefined; resolve: () => void }[] = [];
  const port: TimerPort = {
    ...virtual.port,
    setTimeout: (callback, delayMs) => {
      const handle = virtual.port.setTimeout(() => {
        delays.delete(handle);
        callback();
      }, delayMs);
      delays.set(handle, delayMs);
      const woken = waiting.filter((wait) => wait.delayMs === undefined || wait.delayMs === delayMs);
      waiting = waiting.filter((wait) => !woken.includes(wait));
      for (const wait of woken) wait.resolve();
      return handle;
    },
    clearTimeout: (handle) => {
      delays.delete(handle);
      virtual.port.clearTimeout(handle);
    },
  };
  return {
    ...virtual,
    port,
    armed: (delayMs) => new Promise<void>((resolve) => {
      if (delayMs !== undefined && [...delays.values()].includes(delayMs)) resolve();
      else waiting.push({ delayMs, resolve });
    }),
  };
}
