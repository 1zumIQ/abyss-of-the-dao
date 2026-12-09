// @vitest-environment node

import * as TestClock from 'effect/testing/TestClock';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { liveRunner } from '@daoyuan/effect-kit/run';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';
import { runnerTimers } from '@daoyuan/effect-kit/timers';

let test: TestRunner;

beforeEach(() => {
  test = makeTestRunner();
});

afterEach(() => test.dispose());

describe('runner timers', () => {
  // Pins the live ordering of `setTimeout(callback, 0)`, so this test waits on
  // the real event loop: for the last timer it queued.
  it('runs a zero delay in a later task on the live runner, in order with other zero-delay timers', async () => {
    const timers = runnerTimers(liveRunner);
    const order: string[] = [];
    setTimeout(() => { order.push('earlier timer'); }, 0);
    timers.setTimeout(() => { order.push('kernel timer'); }, 0);
    queueMicrotask(() => { order.push('microtask'); });
    const synchronous = [...order];
    await new Promise<void>((resolve) => {
      setTimeout(() => {
        order.push('later timer');
        resolve();
      }, 0);
    });

    expect({ synchronous, order }).toEqual({
      synchronous: [],
      order: ['microtask', 'earlier timer', 'kernel timer', 'later timer'],
    });
  });

  it('runs a zero delay on a test runner only when the test advances the clock', async () => {
    const timers = runnerTimers(test.runner);
    const fired: string[] = [];
    timers.setTimeout(() => { fired.push('poll'); }, 0);
    const whenArmed = [...fired];

    await test.advance('1 milli');

    expect({ whenArmed, fired }).toEqual({ whenArmed: [], fired: ['poll'] });
  });

  it('cancels a timer that has not fired', async () => {
    const timers = runnerTimers(test.runner);
    const fired: string[] = [];
    const handle = timers.setTimeout(() => { fired.push('deadline'); }, 30_000);

    timers.clearTimeout(handle);
    await test.advance('1 minute');

    expect(fired).toEqual([]);
  });

  it('reads a monotonic time that moves with the clock and not with the wall time', async () => {
    const timers = runnerTimers(test.runner);
    const start = timers.now();
    await test.advance('5 seconds');
    const advanced = timers.now();

    // A wall-clock correction (an NTP step, a changed system time) moves the wall time back.
    await test.runner.runPromiseExit(TestClock.setTime(0));

    expect({ advanced: advanced - start, corrected: timers.now() - start }).toEqual({ advanced: 5_000, corrected: 5_000 });
  });
});
