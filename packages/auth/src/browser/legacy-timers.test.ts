import * as Effect from 'effect/Effect';
import { describe, expect, it } from 'vitest';

import { runnerFromLegacyTimers } from './legacy-timers';

/** Timers that run only when the test fires them, as an older caller's injected port might. */
function manualTimers() {
  const pending = new Map<number, Readonly<{ callback: () => void; delayMs: number }>>();
  let next = 0;
  return {
    pending,
    port: {
      now: () => 1_000,
      setTimeout: (callback: () => void, delayMs: number) => {
        next += 1;
        pending.set(next, { callback, delayMs });
        return next;
      },
      clearTimeout: (timer: unknown) => { pending.delete(timer as number); },
    },
  };
}

describe('runnerFromLegacyTimers', () => {
  it('sleeps on the caller\'s timers and wakes only when they fire', async () => {
    const timers = manualTimers();
    const runner = runnerFromLegacyTimers(timers.port);
    let woke = false;
    runner.runFork(Effect.sleep(250).pipe(Effect.andThen(Effect.sync(() => { woke = true; }))));

    expect([...timers.pending.values()].map((timer) => timer.delayMs)).toEqual([250]);
    expect(woke).toBe(false);
    const done = runner.runPromiseExit(Effect.yieldNow);
    for (const timer of timers.pending.values()) timer.callback();
    await done;
    await runner.runPromiseExit(Effect.yieldNow);

    expect(woke).toBe(true);
  });

  it('clears the caller\'s timer when the sleep is interrupted', async () => {
    const timers = manualTimers();
    const runner = runnerFromLegacyTimers(timers.port);
    const fiber = runner.runFork(Effect.sleep(250));
    expect(timers.pending.size).toBe(1);

    fiber.interruptUnsafe();
    await runner.runPromiseExit(Effect.yieldNow);

    expect(timers.pending.size).toBe(0);
  });

  it('reads the caller\'s clock', () => {
    const runner = runnerFromLegacyTimers(manualTimers().port);
    expect(runner.runSync(Effect.clockWith((clock) => Effect.sync(() => clock.currentTimeMillisUnsafe())))).toBe(1_000);
  });
});
