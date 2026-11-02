// @vitest-environment node

import { afterEach, describe, expect, it, vi } from 'vitest';

import { withHostReadDeadline, withHostWriteDeadline } from './deadline';
import { HOST_READ_TIMEOUT_MS, HOST_WRITE_TIMEOUT_MS, WorkshopTavernHostError } from './errors';
import { createHostOperationScope } from './scope';

afterEach(() => {
  vi.useRealTimers();
});

describe('host read deadlines', () => {
  it('aborts the read at its deadline and names the owned requests', async () => {
    vi.useFakeTimers();
    const scope = createHostOperationScope({ operation: 'apply preflight' });
    let signal: AbortSignal | undefined;
    const settingsArrived = vi.fn();
    const read = withHostReadDeadline(scope, {
      hostOperation: 'readWorkshopWorldbookSnapshot',
      describeRequests: () => [{ endpoint: 'settings', phase: 'awaiting-response' }],
    }, async (readSignal) => {
      signal = readSignal;
      await new Promise((resolve) => setTimeout(resolve, HOST_READ_TIMEOUT_MS + 1_000));
      // A late response must not start the next stage of an abandoned read.
      if (!readSignal.aborted) settingsArrived();
    });
    const rejected = expect(read).rejects.toMatchObject({
      reason: 'host-operation-timeout',
      hostOperation: 'readWorkshopWorldbookSnapshot',
      timeoutMs: HOST_READ_TIMEOUT_MS,
      reads: [{ endpoint: 'settings', phase: 'awaiting-response' }],
    });
    await vi.advanceTimersByTimeAsync(HOST_READ_TIMEOUT_MS);
    await rejected;
    expect(signal?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(settingsArrived).not.toHaveBeenCalled();
    expect(scope.ended).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('aborts the read when its operation ends and reports nothing new', async () => {
    const scope = createHostOperationScope({ operation: 'content runtime refresh' });
    let signal: AbortSignal | undefined;
    const read = withHostReadDeadline(scope, { hostOperation: 'listNames' }, (readSignal) => {
      signal = readSignal;
      return new Promise<never>(() => undefined);
    });
    scope.end('superseded');
    await expect(read).rejects.toMatchObject({ ending: 'superseded' });
    expect(signal?.aborted).toBe(true);
  });

  it('names the host operation on a failure that settled before the deadline', async () => {
    const scope = createHostOperationScope({ operation: 'snapshot capture' });
    await expect(withHostReadDeadline(scope, { hostOperation: 'readSettings' }, () => {
      throw new WorkshopTavernHostError('host-http-error', 'SillyTavern persistence was not confirmed');
    })).rejects.toMatchObject({
      reason: 'host-http-error',
      hostOperation: 'readSettings',
      hostPhase: 'settled-with-error',
      deadlineMs: HOST_READ_TIMEOUT_MS,
    });
  });
});

describe('host write deadlines', () => {
  it('bounds the wait without cancelling the write and hands back the pending write', async () => {
    vi.useFakeTimers();
    let finish!: () => void;
    const write = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    let pending: Promise<unknown> | undefined;
    const waited = withHostWriteDeadline({
      writeTarget: 'managed-worldbook',
      onAbandoned: (abandoned) => { pending = abandoned; },
    }, write);
    const rejected = expect(waited).rejects.toMatchObject({
      reason: 'host-operation-timeout',
      writeTarget: 'managed-worldbook',
      timeoutMs: HOST_WRITE_TIMEOUT_MS,
    });
    await vi.advanceTimersByTimeAsync(HOST_WRITE_TIMEOUT_MS);
    await rejected;
    // The page derives its host-read evidence from a named read; a write is not one.
    await expect(waited.catch((error: unknown) => error)).resolves.not.toHaveProperty('hostOperation');
    expect(write).toHaveBeenCalledWith();
    finish();
    await expect(pending).resolves.toBeUndefined();
  });
});
