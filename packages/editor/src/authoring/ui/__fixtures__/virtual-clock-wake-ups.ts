import * as Effect from 'effect/Effect';
import * as TestClock from 'effect/testing/TestClock';
import { vi } from 'vitest';

import type { EffectRunner } from '@daoyuan/effect-kit/run';

/**
 * Waits until work sleeps on a test runner's virtual clock and returns how
 * long until the earliest sleeper wakes. Work that sleeps after awaiting a
 * Promise (a retry after a failed request) registers its sleep only once that
 * Promise settles, and `advance` moves only the sleeps already registered, so
 * a test waits for the sleep itself before it moves the clock.
 */
export function nextWakeUp(runner: EffectRunner): Promise<number> {
  return vi.waitFor(() => {
    const { timestamp, sleeps } = runner.runSync(TestClock.testClockWith((clock) => Effect.sync(() => clock.stateUnsafe())));
    const earliest = sleeps[0];
    if (earliest === undefined) throw new Error('Nothing sleeps on the virtual clock yet');
    return earliest[0] - timestamp;
  });
}
