// @vitest-environment node

import * as Effect from 'effect/Effect';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { fork } from '@daoyuan/effect-kit/run';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';

let test: TestRunner;

beforeEach(() => {
  test = makeTestRunner();
});

afterEach(() => test.dispose());

describe('test runner wake-ups', () => {
  it('waits for a sleep that starts only after a Promise settles, and says how far away it is', async () => {
    const attempts: string[] = [];
    const request = (): Promise<void> => new Promise((resolve) => { setImmediate(resolve); });
    fork(Effect.promise(request).pipe(
      Effect.andThen(Effect.sleep('3 seconds')),
      Effect.andThen(Effect.sync(() => { attempts.push('retry'); })),
    ), { runner: test.runner });

    const delay = await test.nextWakeUp();
    await test.advance(delay);

    expect({ delay, attempts }).toEqual({ delay: 3000, attempts: ['retry'] });
  });

  it('counts a sleep while it waits and no longer once its fiber is interrupted', async () => {
    const deadline = fork(Effect.sleep('30 seconds'), { runner: test.runner });
    await test.nextWakeUp();
    const waiting = test.pendingSleeps();

    deadline.interruptUnsafe();
    await test.advance(0);

    expect({ waiting, left: test.pendingSleeps() }).toEqual({ waiting: 1, left: 0 });
  });
});
