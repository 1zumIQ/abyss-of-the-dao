import { expect, it, vi } from 'vitest';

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

import { deferWorkshopCleanupOutbox } from './publisher';

it('binds the deployed queue, database and request lifetime to durable Outbox delivery', async () => {
  const outboxId = '019b1022-8a8e-7a86-96e8-3d458ac32001';
  const uploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac32002';
  const payload = { schemaVersion: 1, data: { outboxId, uploadIntentId } };
  let deferredTask: (() => Promise<void>) | undefined;
  mocks.read.mockResolvedValue({
    outboxId,
    topic: 'asset_expiry',
    aggregateId: uploadIntentId,
    payload,
    availableAt: new Date(0),
    createdAt: new Date(0),
  });
  mocks.defer.mockImplementation((task: () => Promise<void>) => { deferredTask = task; });
  const error = new Error('Queue unavailable');
  mocks.send.mockRejectedValue(error);
  mocks.project.mockReturnValue({ kind: 'BoundQueueFailure' });

  deferWorkshopCleanupOutbox(outboxId, {});
  expect(mocks.send).not.toHaveBeenCalled();
  await deferredTask?.();

  expect(mocks.send).toHaveBeenCalledWith('asset_expiry', payload, {});
  expect(mocks.remove).not.toHaveBeenCalled();
  expect(mocks.report).toHaveBeenCalledWith(error, expect.objectContaining({
    operation: 'publish_cleanup_outbox',
    workItemId: outboxId,
    errorProjection: { kind: 'BoundQueueFailure' },
  }));
});
