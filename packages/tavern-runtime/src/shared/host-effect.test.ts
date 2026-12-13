// @vitest-environment node

import { getEventListeners } from 'node:events';

import * as Effect from 'effect/Effect';
import { describe, expect, it, vi } from 'vitest';

import { runPromise } from '@daoyuan/effect-kit/run';

import { untilAborted } from './host-effect';

describe('untilAborted', () => {
  it('fails with the abort reason and leaves no listener when the signal wins', async () => {
    const controller = new AbortController();
    const reason = new Error('the caller left');
    const running = runPromise(untilAborted(Effect.never, controller.signal));
    await vi.waitFor(() => { expect(getEventListeners(controller.signal, 'abort')).toHaveLength(1); });

    controller.abort(reason);
    await expect(running).rejects.toBe(reason);
    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0);
  });

  it('leaves no listener when the work wins', async () => {
    const controller = new AbortController();
    await expect(runPromise(untilAborted(Effect.succeed('done'), controller.signal))).resolves.toBe('done');
    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0);
  });

  it('starts nothing for a signal that already aborted', async () => {
    const controller = new AbortController();
    const reason = new Error('the caller left');
    controller.abort(reason);
    const work = vi.fn(() => 'started');
    await expect(runPromise(untilAborted(Effect.sync(work), controller.signal))).rejects.toBe(reason);
    expect(work).not.toHaveBeenCalled();
  });
});
