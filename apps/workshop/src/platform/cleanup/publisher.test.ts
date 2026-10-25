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

vi.mock('@daoyuan/database/workshop/cleanup-outbox', async importOriginal => ({
  ...(await importOriginal<typeof import('@daoyuan/database/workshop/cleanup-outbox')>()),
  readWorkshopCleanupOutbox: mocks.read,
  readWorkshopCleanupOutboxPage: mocks.readPage,
  deleteWorkshopCleanupOutbox: mocks.remove,
}));

vi.mock('#workshop/provider/cleanup-queues', () => ({
  sendWorkshopCleanupQueueMessage: mocks.send,
  projectWorkshopCleanupQueueFailure: mocks.project,
}));

vi.mock('#workshop/provider/request-lifecycle', () => ({
  deferWorkshopTask: mocks.defer,
}));

vi.mock('@/platform/database', () => ({
  withWorkshopDb: async (operation: (database: {
    transaction: <Result>(
      callback: (transaction: object) => Promise<Result>,
    ) => Promise<Result>;
  }) => Promise<unknown>) => operation({
    transaction: callback => callback({}),
  }),
}));

vi.mock('@daoyuan/workshop-observability/server/reporter', () => ({
  reportWorkshopFailure: mocks.report,
}));

import {
  deferWorkshopCleanupOutbox,
  publishWorkshopCleanupOutbox,
} from './publisher';
import { reconcileWorkshopCleanupOutbox } from './reconciliation';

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

  it('retains the row when Queue handoff fails', async () => {
    mocks.read.mockResolvedValue(expiryRow());
    mocks.send.mockRejectedValue(new Error('Queue unavailable'));

    await expect(publishWorkshopCleanupOutbox(outboxId, {}, now))
      .rejects.toThrow('Queue unavailable');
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
    mocks.remove
      .mockRejectedValueOnce(new Error('database unavailable after send'))
      .mockResolvedValueOnce(true);

    await expect(publishWorkshopCleanupOutbox(outboxId, {}, now))
      .rejects.toThrow('database unavailable after send');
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

  it('fails closed on an inconsistent persisted identity', async () => {
    mocks.read.mockResolvedValue(expiryRow({
      aggregateId: '019b1022-8a8e-7a86-96e8-3d458ac32003',
    }));

    await expect(publishWorkshopCleanupOutbox(outboxId, {}, now))
      .rejects.toThrow(/identity is inconsistent/u);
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
