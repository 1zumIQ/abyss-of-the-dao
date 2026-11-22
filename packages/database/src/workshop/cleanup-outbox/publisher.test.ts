import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  readPage: vi.fn(),
  remove: vi.fn(),
  send: vi.fn(),
  project: vi.fn(),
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
import { createWorkshopCleanupOutboxPublisher } from './publisher';
import { createWorkshopCleanupOutboxReconciler } from './reconciliation';

const transaction = {} as WorkshopDatabaseTransaction;
const database = {
  transaction: async <Result>(callback: (value: WorkshopDatabaseTransaction) => Promise<Result>) => (
    callback(transaction)
  ),
} as WorkshopDatabase;
const withDatabase: WorkshopDatabaseExecutor = async operation => operation(database);
const delivery = {
  withDatabase,
  sendMessage: mocks.send,
  projectFailure: mocks.project,
  reportFailure: mocks.report,
};
const {
  publish: publishWorkshopCleanupOutbox,
  defer: deferWorkshopCleanupOutbox,
} = createWorkshopCleanupOutboxPublisher({ ...delivery, deferTask: mocks.defer });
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

describe('Workshop cleanup Outbox publisher', () => {
  beforeEach(() => {
    for (const mock of Object.values(mocks)) mock.mockReset();
    mocks.remove.mockResolvedValue(true);
    mocks.send.mockResolvedValue(undefined);
    mocks.project.mockReturnValue({
      kind: 'WorkshopDevelopmentCleanupQueueError',
      code: 'QUEUE_PUSH_FORBIDDEN',
      phase: 'push',
      providerStatus: 403,
    });
  });

  it('hands off the current payload before deleting the exact pending row', async () => {
    mocks.read.mockResolvedValue(expiryRow());

    await expect(publishWorkshopCleanupOutbox(outboxId, {}, now)).resolves.toEqual({
      status: 'sent',
      outboxId,
    });
    expect(mocks.send).toHaveBeenCalledWith(
      'asset_expiry',
      expiryRow().payload,
      { delaySeconds: 10 },
    );
    expect(mocks.remove).toHaveBeenCalledWith({}, outboxId);
    expect(mocks.send.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.remove.mock.invocationCallOrder[0]!,
    );
  });

  it.each([
    [-1, {}],
    [0, {}],
    [1, { delaySeconds: 1 }],
    [86_400_001, { delaySeconds: 86_400 }],
  ])('preserves scheduled availability within Queue delay bounds (%i ms)', async (delayMs, options) => {
    mocks.read.mockResolvedValue(expiryRow({ availableAt: new Date(now.getTime() + delayMs) }));

    await publishWorkshopCleanupOutbox(outboxId, {}, now);

    expect(mocks.send).toHaveBeenCalledWith('asset_expiry', expiryRow().payload, options);
  });

  it('retains the row when Queue handoff fails', async () => {
    mocks.read.mockResolvedValue(expiryRow());
    const queueError = new Error('Queue unavailable');
    mocks.send.mockRejectedValue(queueError);

    await expect(publishWorkshopCleanupOutbox(outboxId, {}, now))
      .rejects.toBe(queueError);
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it('reports the provider-owned failure projection after a deferred handoff', async () => {
    const queueError = new Error('Queue unavailable');
    let deferredTask: (() => Promise<void>) | undefined;
    mocks.read.mockResolvedValue(expiryRow());
    mocks.send.mockRejectedValue(queueError);
    mocks.defer.mockImplementation((task: () => Promise<void>) => {
      deferredTask = task;
    });

    deferWorkshopCleanupOutbox(outboxId, {});
    await deferredTask?.();

    expect(mocks.project).toHaveBeenCalledWith(queueError);
    expect(mocks.report).toHaveBeenCalledWith(queueError, expect.objectContaining({
      operation: 'publish_cleanup_outbox',
      errorProjection: {
        kind: 'WorkshopDevelopmentCleanupQueueError',
        code: 'QUEUE_PUSH_FORBIDDEN',
        phase: 'push',
        providerStatus: 403,
      },
    }));
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it('reports a request-lifecycle scheduling failure without failing the committed caller', async () => {
    const schedulingError = new Error('after() called outside a request scope');
    mocks.defer.mockImplementation(() => { throw schedulingError; });

    expect(() => deferWorkshopCleanupOutbox(outboxId, {})).not.toThrow();
    expect(mocks.report).toHaveBeenCalledWith(schedulingError, expect.objectContaining({
      operation: 'publish_cleanup_outbox',
      workItemId: outboxId,
      retryable: true,
    }));
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it('safely sends a duplicate when Queue accepted the first handoff but deletion failed', async () => {
    mocks.read.mockResolvedValue(expiryRow());
    const removeError = new Error('database unavailable after send');
    mocks.remove
      .mockRejectedValueOnce(removeError)
      .mockResolvedValueOnce(true);

    await expect(publishWorkshopCleanupOutbox(outboxId, {}, now))
      .rejects.toBe(removeError);
    await expect(publishWorkshopCleanupOutbox(outboxId, {}, now)).resolves.toEqual({
      status: 'sent',
      outboxId,
    });

    expect(mocks.send).toHaveBeenCalledTimes(2);
    expect(mocks.remove).toHaveBeenCalledTimes(2);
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
    expect(mocks.remove).toHaveBeenCalledWith({}, outboxId);
  });

  it('reports the provider-owned failure projection during reconciliation', async () => {
    const queueError = new Error('Queue unavailable');
    mocks.readPage.mockResolvedValue([expiryRow()]);
    mocks.send.mockRejectedValue(queueError);

    await expect(reconcileWorkshopCleanupOutbox('asset_expiry', {}, now))
      .resolves.toMatchObject({ failedCount: 1, sentCount: 0 });

    expect(mocks.project).toHaveBeenCalledWith(queueError);
    expect(mocks.report).toHaveBeenCalledWith(queueError, expect.objectContaining({
      operation: 'reconcile_cleanup_outbox',
      errorProjection: {
        kind: 'WorkshopDevelopmentCleanupQueueError',
        code: 'QUEUE_PUSH_FORBIDDEN',
        phase: 'push',
        providerStatus: 403,
      },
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
    const rowAt = (index: number) => {
      const id = `019b1022-8a8e-7a86-96e8-3d458ac3${index.toString(16).padStart(4, '0')}`;
      return expiryRow({
        outboxId: id,
        payload: { schemaVersion: 1, data: { outboxId: id, uploadIntentId } },
        availableAt: now,
        createdAt: new Date(now.getTime() - 60_000 + index),
      });
    };
    const rows = Array.from({ length: 101 }, (_, index) => rowAt(index));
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
    expect(mocks.remove).toHaveBeenCalledWith({}, last.outboxId);
  });

  it('stops after five full pages of rows that keep failing and reports more pending', async () => {
    const rows = Array.from({ length: 6 * 100 + 1 }, (_, index) => {
      const id = `019b1022-8a8e-7a86-96e8-3d458ac3${index.toString(16).padStart(4, '0')}`;
      return expiryRow({
        outboxId: id,
        payload: { schemaVersion: 1, data: { outboxId: id, uploadIntentId } },
        availableAt: now,
        createdAt: new Date(now.getTime() - 60_000 + index),
      });
    });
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
    const rows = Array.from({ length: 12 }, (_, index) => {
      const id = `019b1022-8a8e-7a86-96e8-3d458ac3${index.toString(16).padStart(4, '0')}`;
      return expiryRow({
        outboxId: id,
        payload: { schemaVersion: 1, data: { outboxId: id, uploadIntentId } },
        availableAt: now,
        createdAt: new Date(now.getTime() - 60_000 + index),
      });
    });
    mocks.readPage.mockResolvedValue(rows);
    const budget = new AbortController();
    // The first sends are slow enough to outlast the pass.
    mocks.send.mockImplementation(async () => { budget.abort(); });

    const result = await reconcileWorkshopCleanupOutbox('asset_expiry', {}, now, budget.signal);

    const sent = new Set(mocks.remove.mock.calls.map(([, id]) => id));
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

  it('fails closed on an inconsistent persisted identity', async () => {
    mocks.read.mockResolvedValue(expiryRow({
      aggregateId: '019b1022-8a8e-7a86-96e8-3d458ac32003',
    }));

    // The identity guard throws a plain Error; its message is its only identity.
    await expect(publishWorkshopCleanupOutbox(outboxId, {}, now))
      .rejects.toThrow('identity is inconsistent');
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it('treats a concurrently completed Outbox as already handed off', async () => {
    mocks.read.mockResolvedValue(null);

    await expect(publishWorkshopCleanupOutbox(outboxId, {}, now)).resolves.toEqual({
      status: 'missing',
      outboxId,
    });
    expect(mocks.send).not.toHaveBeenCalled();
  });
});
