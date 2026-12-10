// @vitest-environment node

import * as Effect from 'effect/Effect';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';

let test: TestRunner;

beforeEach(() => {
  test = makeTestRunner();
});

afterEach(() => test.dispose());

describe('lifetime timer slots', () => {
  it('runs an armed action once its delay has passed', async () => {
    const lifetime = createLifetime(test.runner);
    const fired: string[] = [];
    lifetime.slot().arm('750 millis', () => { fired.push('reoffer'); });

    await test.advance('749 millis');
    const early = [...fired];
    await test.advance('1 milli');

    expect({ early, fired }).toEqual({ early: [], fired: ['reoffer'] });
  });

  it('replaces the pending action when a slot is armed again', async () => {
    const lifetime = createLifetime(test.runner);
    const slot = lifetime.slot();
    const fired: string[] = [];
    slot.arm('20 seconds', () => { fired.push('frame loading'); });
    slot.arm('5 seconds', () => { fired.push('frame startup'); });

    await test.advance('1 minute');

    expect(fired).toEqual(['frame startup']);
  });

  it('says whether an action is waiting: not before arming, after it ran, or once cleared', async () => {
    const slot = createLifetime(test.runner).slot();
    const armed: boolean[] = [slot.armed];
    slot.arm('1 second', () => { armed.push(slot.armed); });
    armed.push(slot.armed);

    await test.advance('1 second');
    slot.arm('1 second', () => undefined);
    slot.clear();
    armed.push(slot.armed);

    expect(armed).toEqual([false, true, false, false]);
  });

  it('keeps two concerns apart: clearing one slot leaves the other armed', async () => {
    const lifetime = createLifetime(test.runner);
    const reoffer = lifetime.slot();
    const replay = lifetime.slot();
    const fired: string[] = [];
    reoffer.arm('750 millis', () => { fired.push('reoffer'); });
    replay.arm('750 millis', () => { fired.push('replay'); });

    reoffer.clear();
    await test.advance('1 second');

    expect(fired).toEqual(['replay']);
  });

  it('interrupts every slot of the lifetime and of its children when it closes', async () => {
    const lifetime = createLifetime(test.runner);
    const attempt = lifetime.child();
    const fired: string[] = [];
    lifetime.slot().arm('20 seconds', () => { fired.push('deadline'); });
    attempt.slot().arm('750 millis', () => { fired.push('reoffer'); });

    lifetime.close();
    await test.advance('1 minute');

    expect({ fired, closed: lifetime.closed }).toEqual({ fired: [], closed: true });
  });

  it('lets an action close the lifetime that armed it', async () => {
    const lifetime = createLifetime(test.runner);
    const released: string[] = [];
    lifetime.defer(() => { released.push('iframe'); });
    const deadline = lifetime.slot();
    const other = lifetime.slot();
    other.arm('30 seconds', () => { released.push('late action'); });
    deadline.arm('20 seconds', () => { lifetime.close(); });

    await test.advance('1 minute');

    expect(released).toEqual(['iframe']);
  });

  it('raises a throwing action as a defect instead of losing it', async () => {
    const defect = new RangeError('stale state');
    const reportError = vi.fn<(error: unknown) => void>();
    vi.stubGlobal('reportError', reportError);
    try {
      createLifetime(test.runner).slot().arm('1 second', () => { throw defect; });

      await test.advance('1 second');

      expect(reportError).toHaveBeenCalledWith(defect);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('lifetime zero delays', () => {
  // Pins the live ordering a zero delay had as `setTimeout(callback, 0)`, so
  // this test waits on the real event loop: for the last timer it queued.
  it('runs a zero delay in a later task on the live clock, in order with other zero-delay timers', async () => {
    const lifetime = createLifetime(liveRunner);
    const order: string[] = [];
    setTimeout(() => { order.push('earlier timer'); }, 0);
    lifetime.slot().arm(0, () => { order.push('slot'); });
    queueMicrotask(() => { order.push('microtask'); });
    const synchronous = [...order];
    await new Promise<void>((resolve) => {
      setTimeout(() => {
        order.push('later timer');
        resolve();
      }, 0);
    });
    lifetime.close();

    expect({ synchronous, order }).toEqual({
      synchronous: [],
      order: ['microtask', 'earlier timer', 'slot', 'later timer'],
    });
  });

  it('runs a zero delay on the test clock only when the test advances it', async () => {
    const slot = createLifetime(test.runner).slot();
    const fired: string[] = [];
    slot.arm(0, () => { fired.push('replay'); });
    const whenArmed = [...fired];

    await test.advance('1 milli');

    expect({ whenArmed, fired }).toEqual({ whenArmed: [], fired: ['replay'] });
  });
});

describe('lifetime after close', () => {
  it('starts nothing in a closed lifetime and releases what it is handed at once', async () => {
    const parent = createLifetime(test.runner);
    const lifetime = parent.child();
    const armedBeforeClose = lifetime.slot();
    parent.close();
    const released: string[] = [];
    const heard: string[] = [];
    const fired: string[] = [];
    const settle = vi.fn();
    const target = new EventTarget();

    lifetime.defer(() => { released.push('deferred'); });
    const resource = lifetime.acquire(() => 'port', (port) => { released.push(port); });
    lifetime.listen(target, 'message', () => { heard.push('message'); });
    lifetime.slot().arm(0, () => { fired.push('new slot'); });
    armedBeforeClose.arm(0, () => { fired.push('earlier slot'); });
    armedBeforeClose.clear();
    lifetime.await(Effect.succeed('probe'), settle);
    lifetime.child().defer(() => { released.push('child'); });
    target.dispatchEvent(new Event('message'));
    await test.advance('1 minute');

    expect({ closed: lifetime.closed, resource, released, heard, fired, settled: settle.mock.calls.length }).toEqual({
      closed: true, resource: 'port', released: ['deferred', 'port', 'child'], heard: [], fired: [], settled: 0,
    });
  });
});

describe('lifetime resources', () => {
  it('releases resources in reverse order when it closes', () => {
    const lifetime = createLifetime(test.runner);
    const released: string[] = [];
    lifetime.acquire(() => 'iframe', (name) => { released.push(name); });
    lifetime.defer(() => { released.push('connection'); });
    lifetime.child().defer(() => { released.push('port'); });

    lifetime.close();

    expect(released).toEqual(['port', 'connection', 'iframe']);
  });

  it('removes a listener when its lifetime closes', () => {
    const lifetime = createLifetime(test.runner);
    const target = new EventTarget();
    const heard: string[] = [];
    lifetime.listen(target, 'message', (event) => { heard.push(event.type); });
    target.dispatchEvent(new Event('message'));

    lifetime.close();
    target.dispatchEvent(new Event('message'));

    expect(heard).toEqual(['message']);
  });
});

describe('lifetime waits', () => {
  it('hands a failed wait to its settle function with the failure as raised', async () => {
    const lifetime = createLifetime(test.runner);
    const failure = new TypeError('probe');
    const settled = new Promise((resolve) => {
      lifetime.await(Effect.fail(failure), resolve);
    });

    await expect(settled).resolves.toEqual({ kind: 'failed', error: failure });
  });

  it('aborts what it waits for and settles nothing when the lifetime closes', async () => {
    const lifetime = createLifetime(test.runner);
    let signal: AbortSignal | undefined;
    const settle = vi.fn();
    lifetime.await(Effect.tryPromise({
      try: (abort) => {
        signal = abort;
        return new Promise<never>(() => undefined);
      },
      catch: (cause) => cause,
    }), settle);

    lifetime.close();
    await test.advance('1 minute');

    expect({ aborted: signal?.aborted, settled: settle.mock.calls.length }).toEqual({ aborted: true, settled: 0 });
  });
});
