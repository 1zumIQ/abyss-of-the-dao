import type { TimerPort } from '@daoyuan/effect-kit/timer-port';

type Scheduled = { readonly id: number; readonly at: number; readonly callback: () => void };

export type VirtualTimers = Readonly<{
  port: TimerPort;
  /**
   * Moves time forward and runs every timer that falls due, in due order,
   * including timers those callbacks schedule inside the window. Synchronous:
   * it never touches the event loop, so it cannot interleave with a test's
   * real promises.
   */
  advance: (durationMs: number) => void;
  /** Timers not yet run or cleared. */
  pending: () => number;
}>;

/** A `TimerPort` whose time moves only when the test says so. */
export function createVirtualTimers(startMs = 0): VirtualTimers {
  let now = startMs;
  let nextId = 1;
  const scheduled = new Map<number, Scheduled>();

  function nextDue(limit: number): Scheduled | undefined {
    let due: Scheduled | undefined;
    for (const timer of scheduled.values()) {
      if (timer.at <= limit && (due === undefined || timer.at < due.at || (timer.at === due.at && timer.id < due.id))) due = timer;
    }
    return due;
  }

  return {
    port: {
      now: () => now,
      setTimeout: (callback, delayMs) => {
        const id = nextId++;
        scheduled.set(id, { id, at: now + Math.max(0, Number.isFinite(delayMs) ? delayMs : 0), callback });
        return id;
      },
      clearTimeout: (handle) => { scheduled.delete(handle as number); },
    },
    advance: (durationMs) => {
      const target = now + Math.max(0, durationMs);
      for (let due = nextDue(target); due !== undefined; due = nextDue(target)) {
        scheduled.delete(due.id);
        now = due.at;
        due.callback();
      }
      now = target;
    },
    pending: () => scheduled.size,
  };
}
