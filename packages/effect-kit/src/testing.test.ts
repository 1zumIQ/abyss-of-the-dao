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
});
