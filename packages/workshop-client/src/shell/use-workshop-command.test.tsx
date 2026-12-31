/** @vitest-environment jsdom */

import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import * as z from 'zod';

import { WorkshopDataError } from '@daoyuan/workshop-client/data';
import { noteWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';

import { WorkshopMutationError } from './client-http';
import { useWorkshopClientRequestId, useWorkshopCommand } from './use-workshop-command';

function renderCommand(options: Readonly<{ disabled?: boolean; refreshProjections?: () => Promise<unknown> }> = {}) {
  const refreshProjections = vi.fn(options.refreshProjections ?? (async () => undefined));
  const hook = renderHook(({ disabled }: Readonly<{ disabled?: boolean }>) => useWorkshopCommand<'approve' | 'reject'>({
    ...(disabled === undefined ? {} : { disabled }),
    refreshProjections,
  }), { initialProps: { disabled: options.disabled } });
  return { hook, refreshProjections };
}

/** A projection read its client filed, as every reload of Workshop data fails. */
function failedRead(): WorkshopDataError {
  const error = new WorkshopDataError('http-status', 'Projection unavailable', 503);
  noteWorkshopClientFailure(error, { subsystem: 'review', operation: 'get_submission' });
  return error;
}

describe('useWorkshopCommand', () => {
  it('commits once, refreshes its projections and stays final', async () => {
    const { hook, refreshProjections } = renderCommand();
    const send = vi.fn(async () => undefined);

    await act(async () => {
      await expect(hook.result.current.submit('approve', send)).resolves.toEqual({ status: 'committed' });
    });
    expect(hook.result.current.state).toEqual({
      status: 'committed',
      action: 'approve',
      projection: 'current',
      refreshing: false,
    });
    expect(refreshProjections).toHaveBeenCalledOnce();

    await act(async () => {
      await expect(hook.result.current.submit('reject', send)).resolves.toEqual({ status: 'ignored' });
    });
    expect(send).toHaveBeenCalledOnce();
  });

  it('marks a committed command stale when its refresh fails, and reloads it', async () => {
    const unavailable = failedRead();
    const { hook, refreshProjections } = renderCommand({
      refreshProjections: async () => { throw unavailable; },
    });

    await act(async () => { await hook.result.current.submit('approve', async () => undefined); });
    expect(hook.result.current.state).toMatchObject({
      status: 'committed', projection: 'stale', refreshing: false, refreshError: unavailable,
    });

    refreshProjections.mockResolvedValueOnce(undefined);
    await act(() => hook.result.current.reloadCommitted());
    expect(hook.result.current.state).toEqual({
      status: 'committed', action: 'approve', projection: 'reloaded', refreshing: false,
    });

    const laterFailure = failedRead();
    refreshProjections.mockRejectedValueOnce(laterFailure);
    await act(() => hook.result.current.reloadCommitted());
    expect(hook.result.current.state).toMatchObject({ status: 'committed', projection: 'stale', refreshError: laterFailure });
  });

  it('sends nothing while disabled or while a command is in flight', async () => {
    const disabled = renderCommand({ disabled: true });
    const send = vi.fn(async () => undefined);
    await act(async () => {
      await expect(disabled.hook.result.current.submit('approve', send)).resolves.toEqual({ status: 'ignored' });
    });
    expect(send).not.toHaveBeenCalled();
    expect(disabled.hook.result.current.state).toEqual({ status: 'idle' });

    const { hook } = renderCommand();
    let respond!: () => void;
    const slow = vi.fn(() => new Promise<void>((resolve) => { respond = resolve; }));
    let first!: Promise<unknown>;
    act(() => { first = hook.result.current.submit('reject', slow); });
    expect(hook.result.current.state).toEqual({ status: 'pending', action: 'reject' });
    await act(async () => {
      await expect(hook.result.current.submit('reject', slow)).resolves.toEqual({ status: 'ignored' });
    });
    await act(async () => {
      respond();
      await first;
    });
    expect(slow).toHaveBeenCalledOnce();
    expect(hook.result.current.state).toMatchObject({ status: 'committed', action: 'reject' });
  });

  it('reports a failed command, which may be dismissed and sent again', async () => {
    const { hook, refreshProjections } = renderCommand();
    const error = new WorkshopMutationError('Rejected', 409, 'CONFLICT');

    await act(async () => {
      await expect(hook.result.current.submit('reject', async () => { throw error; }))
        .resolves.toEqual({ status: 'failed', error });
    });
    expect(hook.result.current.state).toEqual({ status: 'failed', action: 'reject', error });
    expect(refreshProjections).not.toHaveBeenCalled();

    act(() => hook.result.current.dismissFailure());
    expect(hook.result.current.state).toEqual({ status: 'idle' });

    await act(async () => {
      await expect(hook.result.current.submit('reject', async () => undefined)).resolves.toEqual({ status: 'committed' });
    });
  });
});

describe('useWorkshopClientRequestId', () => {
  it('keeps the request ID after an unknown outcome and replaces it after a definitive failure', () => {
    const { result } = renderHook(() => useWorkshopClientRequestId());
    const initial = result.current.clientRequestId;
    expect(z.uuidv7().safeParse(initial).success).toBe(true);

    act(() => result.current.settle({
      status: 'failed',
      error: new WorkshopMutationError('Unconfirmed', null, null, true),
    }));
    expect(result.current.clientRequestId).toBe(initial);
    act(() => result.current.settle({ status: 'committed' }));
    act(() => result.current.settle({ status: 'ignored' }));
    expect(result.current.clientRequestId).toBe(initial);

    act(() => result.current.settle({
      status: 'failed',
      error: new WorkshopMutationError('Forbidden', 403, 'FORBIDDEN'),
    }));
    const replaced = result.current.clientRequestId;
    expect(replaced).not.toBe(initial);
    expect(z.uuidv7().safeParse(replaced).success).toBe(true);

    act(() => result.current.settle({ status: 'failed', error: new Error('Invalid command') }));
    expect(result.current.clientRequestId).not.toBe(replaced);
  });
});
