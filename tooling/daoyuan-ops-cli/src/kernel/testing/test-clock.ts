import * as Effect from 'effect/Effect';
import * as TestClock from 'effect/testing/TestClock';

import type { TestRunner } from '@daoyuan/effect-kit/testing';

/**
 * Moves a test runner's clock to the wall time, so code that compares the
 * clock with real timestamps (a deadline sent to a worker process, a build's
 * stop time) sees today rather than 1970.
 */
export async function startAtWallTime(test: TestRunner): Promise<void> {
  await test.advance(Date.now());
}

/** Milliseconds until the soonest pending sleep on the runner's clock, if any is pending. */
function nextSleep(test: TestRunner): number | undefined {
  const state = test.runner.runSync(TestClock.testClockWith((clock) => Effect.sync(() => clock.stateUnsafe())));
  const [soonest] = state.sleeps;
  return soonest === undefined ? undefined : soonest[0] - state.timestamp;
}

/**
 * Resolves `pending`, moving the clock to each sleep the code under test
 * starts. That code mixes real I/O (a fetch fake, git, a child process) with
 * timers, so a sleep becomes pending after an unknown number of event-loop
 * turns: this looks once per turn and only ever advances to a sleep that is
 * already pending, so the clock never runs ahead of the code.
 */
export async function settleOnTestClock<A>(test: TestRunner, pending: Promise<A>): Promise<A> {
  let settled = false;
  const done = Promise.allSettled([pending]).then(() => { settled = true; });
  while (!settled) {
    const delay = nextSleep(test);
    if (delay === undefined) await new Promise<void>((resolvePromise) => { setImmediate(resolvePromise); });
    else await test.advance(delay);
  }
  await done;
  return pending;
}
