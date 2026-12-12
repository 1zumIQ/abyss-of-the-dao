import type * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as ManagedRuntime from 'effect/ManagedRuntime';
import * as TestClock from 'effect/testing/TestClock';
import { vi } from 'vitest';

import type { EffectRunner } from '@daoyuan/effect-kit/run';

export type TestRunner = Readonly<{
  /** Pass this to the owner under test in place of `liveRunner`. */
  runner: EffectRunner;
  /**
   * Moves the virtual clock and resolves once every fiber the move woke has
   * run as far as it can. Time never advances on its own.
   */
  advance: (duration: Duration.Input) => Promise<void>;
  /**
   * Waits until something sleeps on the virtual clock and resolves with the
   * milliseconds until the earliest sleeper wakes. Work that sleeps after
   * awaiting a Promise (a retry after a failed request) registers its sleep
   * only once that Promise settles, and `advance` moves only the sleeps
   * already registered, so a test waits for the sleep itself before it moves
   * the clock: `await test.advance(await test.nextWakeUp())`.
   */
  nextWakeUp: () => Promise<number>;
  /**
   * How many sleeps wait on the virtual clock right now. Zero after an owner
   * stops says it left no deadline or retry behind.
   */
  pendingSleeps: () => number;
  /** Interrupts whatever is still running. Call it when the test ends. */
  dispose: () => Promise<void>;
}>;

/**
 * A runner with a virtual clock, for testing an imperative owner (a class, a
 * store, a React tree) that takes an `EffectRunner`. Code that is an Effect
 * end to end is tested with `it.effect` from `@effect/vitest` instead, which
 * provides the same clock.
 */
export function makeTestRunner(): TestRunner {
  const runtime = ManagedRuntime.make(TestClock.layer());
  const clockState = () => runtime.runSync(TestClock.testClockWith((clock) => Effect.sync(() => clock.stateUnsafe())));
  return {
    runner: {
      runFork: (effect, options) => runtime.runFork(effect, options),
      runPromiseExit: (effect, options) => runtime.runPromiseExit(effect, options),
      runSync: (effect) => runtime.runSync(effect),
    },
    advance: (duration) => runtime.runPromise(TestClock.adjust(duration)),
    nextWakeUp: () => vi.waitFor(() => {
      const { timestamp, sleeps } = clockState();
      const earliest = sleeps[0];
      if (earliest === undefined) throw new Error('Nothing sleeps on the virtual clock yet');
      return earliest[0] - timestamp;
    }),
    pendingSleeps: () => clockState().sleeps.length,
    dispose: () => runtime.dispose(),
  };
}
