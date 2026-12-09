// @vitest-environment node

import * as Effect from 'effect/Effect';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';

import { createLifetime } from './session-lifetime';

let test: TestRunner;

beforeEach(() => {
  test = makeTestRunner();
});

afterEach(() => test.dispose());

describe('session lifetime timer slots', () => {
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

describe('session lifetime resources', () => {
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

describe('session lifetime waits', () => {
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
