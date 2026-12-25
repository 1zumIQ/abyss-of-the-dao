import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  readPage: vi.fn(),
  remove: vi.fn(),
  send: vi.fn(),
  defer: vi.fn(),
  report: vi.fn(),
}));

vi.mock('./outbox', async importOriginal => ({
  ...(await importOriginal<typeof import('./outbox')>()),
  readWorkshopCleanupOutbox: mocks.read,
  readWorkshopCleanupOutboxPage: mocks.readPage,
  deleteWorkshopCleanupOutbox: mocks.remove,
}));

import type {
  WorkshopDatabase,
  WorkshopDatabaseExecutor,
  WorkshopDatabaseTransaction,
} from '@daoyuan/database/workshop/contract';
import { runPromise } from '@daoyuan/effect-kit/run';

import { createWorkshopCleanupOutboxPublisher, publishWorkshopCleanupOutboxRows } from './publisher';
import { createWorkshopCleanupOutboxReconciler } from './reconciliation';

const transaction = {} as WorkshopDatabaseTransaction;
const database = {
  transaction: async <Result>(callback: (value: WorkshopDatabaseTransaction) => Promise<Result>) => (
    callback(transaction)
  ),
} as WorkshopDatabase;
const sessions = vi.fn();
const withDatabase: WorkshopDatabaseExecutor = async (operation) => {
  sessions();
  return operation(database);
};
const delivery = {
  withDatabase,
  sendMessage: mocks.send,
  reportFailure: mocks.report,
};
const { defer: deferWorkshopCleanupOutbox } = createWorkshopCleanupOutboxPublisher({
  ...delivery, deferTask: mocks.defer,
});
const reconcileWorkshopCleanupOutbox = createWorkshopCleanupOutboxReconciler(delivery);

const outboxId = '019b1022-8a8e-7a86-96e8-3d458ac32001';
const uploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac32002';
const now = new Date('2026-08-16T12:00:00.000Z');

function expiryRow(overrides: Readonly<Record<string, unknown>> = {}) {
  return {
    outboxId,
    topic: 'asset_expiry',
    aggregateId: uploadIntentId,
    payload: {
      schemaVersion: 1,
      data: { outboxId, uploadIntentId },
    },
    availableAt: new Date(now.getTime() + 10_000),
    createdAt: now,
    ...overrides,
  };
}

/** Pending rows in order, each with its own identity. */
function pendingRows(length: number) {
  return Array.from({ length }, (_, index) => {
    const id = `019b1022-8a8e-7a86-96e8-3d458ac3${index.toString(16).padStart(4, '0')}`;
    return expiryRow({
      outboxId: id,
      payload: { schemaVersion: 1, data: { outboxId: id, uploadIntentId } },
      availableAt: now,
      createdAt: new Date(now.getTime() - 60_000 + index),
    });
  });
}

/** Defers a handoff and runs the task it left for after the response. */
async function handOff(outboxIds: readonly string[]): Promise<void> {
  let task: (() => Promise<void>) | undefined;
  mocks.defer.mockImplementation((deferred: () => Promise<void>) => { task = deferred; });
  deferWorkshopCleanupOutbox(outboxIds, {});
  await task?.();
}

describe('Workshop cleanup Outbox publisher', () => {
  beforeEach(() => {
    for (const mock of Object.values(mocks)) mock.mockReset();
    sessions.mockReset();
    mocks.remove.mockResolvedValue(undefined);
    mocks.send.mockResolvedValue(undefined);
  });

  it('hands off the current payload before deleting the exact pending row', async () => {
    mocks.read.mockResolvedValue([expiryRow()]);

    await handOff([outboxId]);

    expect(mocks.send).toHaveBeenCalledExactlyOnceWith('asset_expiry', expiryRow().payload, expect.any(Object));
    expect(mocks.remove).toHaveBeenCalledExactlyOnceWith({}, [outboxId]);
    expect(mocks.send.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.remove.mock.invocationCallOrder[0]!,
    );
    expect(mocks.report).not.toHaveBeenCalled();
  });

  it('hands a whole mutation off in one task over two database sessions', async () => {
    const rows = pendingRows(40);
    const outboxIds = rows.map((row) => row.outboxId);
    mocks.read.mockResolvedValue(rows);

    await handOff(outboxIds);

    expect(mocks.defer).toHaveBeenCalledOnce();
    expect(mocks.read).toHaveBeenCalledExactlyOnceWith({}, outboxIds);
    expect(mocks.send).toHaveBeenCalledTimes(40);
    expect(mocks.remove).toHaveBeenCalledExactlyOnceWith({}, outboxIds);
    expect(sessions).toHaveBeenCalledTimes(2);
  });

  it('defers no task for a mutation that released nothing', () => {
    deferWorkshopCleanupOutbox([], {});
    expect(mocks.defer).not.toHaveBeenCalled();
  });

  it.each([
    [-1, {}],
    [0, {}],
    [1, { delaySeconds: 1 }],
    [86_400_001, { delaySeconds: 86_400 }],
  ])('preserves scheduled availability within Queue delay bounds (%i ms)', async (delayMs, options) => {
    const row = { ...expiryRow({ availableAt: new Date(now.getTime() + delayMs) }), topic: 'asset_expiry' as const };

    await runPromise(publishWorkshopCleanupOutboxRows(delivery, [row], {
      environment: {}, now, reportFailure: mocks.report,
    }));

    expect(mocks.send).toHaveBeenCalledWith('asset_expiry', expiryRow().payload, options);
  });

  it('retains and reports only the row whose handoff failed, under the owner of its topic', async () => {
    const [rejected, accepted] = pendingRows(2);
    const queueError = new Error('Queue unavailable');
    mocks.read.mockResolvedValue([rejected, accepted]);
    mocks.send.mockRejectedValueOnce(queueError);

    await handOff([rejected!.outboxId, accepted!.outboxId]);

    expect(mocks.report).toHaveBeenCalledExactlyOnceWith(queueError, expect.objectContaining({
      operation: 'publish_cleanup_outbox',
      subsystem: 'assets',
      workItemId: rejected!.outboxId,
    }));
    expect(mocks.remove).toHaveBeenCalledExactlyOnceWith({}, [accepted!.outboxId]);
  });

  it('reports every handoff it could not even read', async () => {
    const readError = new Error('database unavailable');
    const outboxIds = pendingRows(2).map((row) => row.outboxId);
    mocks.read.mockRejectedValue(readError);

    await handOff(outboxIds);

    expect(mocks.report.mock.calls.map(([error, context]) => [error, context.workItemId]))
      .toEqual(outboxIds.map((id) => [readError, id]));
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('reports a request-lifecycle scheduling failure without failing the committed caller', async () => {
    const schedulingError = new Error('after() called outside a request scope');
    mocks.defer.mockImplementation(() => { throw schedulingError; });

    expect(() => deferWorkshopCleanupOutbox([outboxId], {})).not.toThrow();
    expect(mocks.report).toHaveBeenCalledWith(schedulingError, expect.objectContaining({
      operation: 'publish_cleanup_outbox',
      workItemId: outboxId,
      retryable: true,
    }));
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it('keeps accepted rows pending for a duplicate send when their deletion failed', async () => {
    const rows = pendingRows(3);
    const outboxIds = rows.map((row) => row.outboxId);
    const removeError = new Error('database unavailable after send');
    mocks.read.mockResolvedValue(rows);
    mocks.remove.mockRejectedValueOnce(removeError);

    await handOff(outboxIds);
    // One failed statement is one report, not one for each row.
    expect(mocks.report).toHaveBeenCalledExactlyOnceWith(removeError, expect.objectContaining({ subsystem: 'assets' }));
    await handOff(outboxIds);

    expect(mocks.send).toHaveBeenCalledTimes(6);
    expect(mocks.remove).toHaveBeenLastCalledWith({}, outboxIds);
  });

  it('counts a reconciled page whose deletion failed as failed', async () => {
    mocks.readPage.mockResolvedValue(pendingRows(3));
    mocks.remove.mockRejectedValue(new Error('database unavailable after send'));

    await expect(reconcileWorkshopCleanupOutbox('asset_expiry', {}, now))
      .resolves.toMatchObject({ attemptedCount: 3, sentCount: 0, failedCount: 3 });
    expect(mocks.report).toHaveBeenCalledExactlyOnceWith(expect.any(Error), expect.objectContaining({
      operation: 'reconcile_cleanup_outbox',
    }));
  });

  it('reconciles a committed Outbox whose request-side send never happened', async () => {
    mocks.readPage.mockResolvedValue([expiryRow({
      availableAt: now,
      createdAt: new Date(now.getTime() - 1_000),
    })]);

    await expect(reconcileWorkshopCleanupOutbox('asset_expiry', {}, now))
      .resolves.toEqual({
        topic: 'asset_expiry',
        attemptedCount: 1,
        sentCount: 1,
        failedCount: 0,
        hasMore: false,
        oldestCreatedAt: null,
      });

    expect(mocks.send).toHaveBeenCalledOnce();
    expect(mocks.remove).toHaveBeenCalledWith({}, [outboxId]);
  });

  it('reports a failed reconciliation send under the owner of its topic', async () => {
    const queueError = new Error('Queue unavailable');
    mocks.readPage.mockResolvedValue([expiryRow()]);
    mocks.send.mockRejectedValue(queueError);

    await expect(reconcileWorkshopCleanupOutbox('asset_expiry', {}, now))
      .resolves.toMatchObject({ failedCount: 1, sentCount: 0 });

    expect(mocks.report).toHaveBeenCalledWith(queueError, expect.objectContaining({
      operation: 'reconcile_cleanup_outbox',
      subsystem: 'assets',
      workItemId: outboxId,
    }));
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it('summarizes an overdue reconciliation page with its item counts', async () => {
    const createdAt = new Date(now.getTime() - 3 * 60 * 60 * 1_000);
    const secondOutboxId = '019b1022-8a8e-7a86-96e8-3d458ac32009';
    mocks.readPage.mockResolvedValue([
      expiryRow({ createdAt }),
      expiryRow({
        outboxId: secondOutboxId,
        payload: { schemaVersion: 1, data: { outboxId: secondOutboxId, uploadIntentId } },
        createdAt: now,
      }),
    ]);
    mocks.send.mockRejectedValueOnce(new Error('Queue unavailable')).mockResolvedValue(undefined);

    await reconcileWorkshopCleanupOutbox('asset_expiry', {}, now);

    expect(mocks.report).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({
      level: 'warning',
      operation: 'cleanup_outbox_overdue',
      errorProjection: expect.objectContaining({
        counters: {
          attemptedItems: 2,
          sentItems: 1,
          failedItems: 1,
          morePending: 0,
          oldestPendingSeconds: 3 * 60 * 60,
        },
      }),
    }));
  });

  it('reads past a page of rows that keep failing in the same run', async () => {
    const rows = pendingRows(101);
    const last = rows[100]!;
    mocks.readPage
      .mockResolvedValueOnce(rows)
      .mockResolvedValueOnce([last]);
    mocks.send.mockImplementation(async (_topic: string, payload: { data: { outboxId: string } }) => {
      if (payload.data.outboxId !== last.outboxId) throw new Error('Queue rejected the row');
    });

    await expect(reconcileWorkshopCleanupOutbox('asset_expiry', {}, now))
      .resolves.toMatchObject({ attemptedCount: 101, sentCount: 1, failedCount: 100, hasMore: false });
    expect(mocks.readPage).toHaveBeenCalledTimes(2);
    expect(mocks.readPage.mock.calls[1]![3]).toEqual(rows.slice(0, 100).map(row => row.outboxId));
    expect(mocks.remove).toHaveBeenCalledWith({}, [last.outboxId]);
  });

  it('stops after five full pages of rows that keep failing and reports more pending', async () => {
    const rows = pendingRows(6 * 100 + 1);
    mocks.readPage.mockImplementation(async (
      _transaction: unknown,
      _topic: string,
      limit: number,
      excludedOutboxIds: readonly string[],
    ) => {
      const excluded = new Set(excludedOutboxIds);
      return rows.filter(row => !excluded.has(row.outboxId)).slice(0, limit);
    });
    mocks.send.mockRejectedValue(new Error('Queue rejected the row'));

    await expect(reconcileWorkshopCleanupOutbox('asset_expiry', {}, now))
      .resolves.toMatchObject({ attemptedCount: 500, sentCount: 0, failedCount: 500, hasMore: true });
    expect(mocks.readPage).toHaveBeenCalledTimes(5);
    expect(mocks.send).toHaveBeenCalledTimes(500);
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.report).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({
      operation: 'cleanup_outbox_overdue',
      errorProjection: expect.objectContaining({
        counters: expect.objectContaining({ attemptedItems: 500, failedItems: 500, morePending: 1 }),
      }),
    }));
  });

  it('sends no further row once the pass budget ends and reports the rest pending', async () => {
    const rows = pendingRows(12);
    mocks.readPage.mockResolvedValue(rows);
    const budget = new AbortController();
    // The first sends are slow enough to outlast the pass.
    mocks.send.mockImplementation(async () => { budget.abort(); });

    const result = await reconcileWorkshopCleanupOutbox('asset_expiry', {}, now, budget.signal);

    const sent = new Set(mocks.remove.mock.calls.flatMap(([, ids]) => ids));
    const unsent = rows.filter(row => !sent.has(row.outboxId));
    expect(unsent.length).toBeGreaterThan(0);
    expect(mocks.readPage).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ failedCount: 0, hasMore: true, oldestCreatedAt: unsent[0]!.createdAt });
    expect(mocks.report).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({
      operation: 'cleanup_outbox_overdue',
      errorProjection: expect.objectContaining({ counters: expect.objectContaining({ morePending: 1 }) }),
    }));
  });

  it('reads no page when the pass budget ended before the lane began', async () => {
    const budget = new AbortController();
    budget.abort();

    await expect(reconcileWorkshopCleanupOutbox('asset_expiry', {}, now, budget.signal))
      .resolves.toMatchObject({ attemptedCount: 0, hasMore: false });
    expect(mocks.readPage).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('keeps a row with an inconsistent identity and still hands off the others', async () => {
    const [invalid, valid] = pendingRows(2);
    mocks.read.mockResolvedValue([
      { ...invalid!, aggregateId: '019b1022-8a8e-7a86-96e8-3d458ac32003' }, valid,
    ]);

    await handOff([invalid!.outboxId, valid!.outboxId]);

    expect(mocks.report).toHaveBeenCalledExactlyOnceWith(expect.any(Error), expect.objectContaining({
      workItemId: invalid!.outboxId,
    }));
    expect(mocks.send).toHaveBeenCalledExactlyOnceWith('asset_expiry', valid!.payload, expect.any(Object));
    expect(mocks.remove).toHaveBeenCalledExactlyOnceWith({}, [valid!.outboxId]);
  });

  it('treats a concurrently completed Outbox as already handed off', async () => {
    mocks.read.mockResolvedValue([]);

    await handOff([outboxId]);

    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.report).not.toHaveBeenCalled();
  });
});
