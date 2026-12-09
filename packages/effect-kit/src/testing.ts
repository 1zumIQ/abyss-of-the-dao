import type * as Duration from 'effect/Duration';
import * as ManagedRuntime from 'effect/ManagedRuntime';
import * as TestClock from 'effect/testing/TestClock';

import type { EffectRunner } from '@daoyuan/effect-kit/run';

export type TestRunner = Readonly<{
  /** Pass this to the owner under test in place of `liveRunner`. */
  runner: EffectRunner;
  /**
   * Moves the virtual clock and resolves once every fiber the move woke has
   * run as far as it can. Time never advances on its own.
   */
  advance: (duration: Duration.Input) => Promise<void>;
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
  return {
    runner: {
      runFork: (effect, options) => runtime.runFork(effect, options),
      runPromiseExit: (effect, options) => runtime.runPromiseExit(effect, options),
      runSync: (effect) => runtime.runSync(effect),
    },
    advance: (duration) => runtime.runPromise(TestClock.adjust(duration)),
    dispose: () => runtime.dispose(),
  };
}
