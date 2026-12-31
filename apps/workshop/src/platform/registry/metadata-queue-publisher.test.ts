import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  defer: vi.fn(),
  report: vi.fn(),
  send: vi.fn(),
}));

vi.mock('#workshop/provider/registry-metadata-queue', () => ({
  sendWorkshopRegistryMetadataQueueMessage: mocks.send,
}));

vi.mock('#workshop/provider/request-lifecycle', () => ({
  deferWorkshopTask: mocks.defer,
}));

vi.mock('@daoyuan/workshop-observability/server/reporter', () => ({
  reportWorkshopFailure: mocks.report,
}));

import {
  deferWorkshopRegistryMetadataRequest,
  publishWorkshopRegistryMetadataQueueMessage,
} from './metadata-queue-publisher';

const requestId = '019b1022-8a8e-7a86-96e8-3d458ac3a101';

describe('Workshop Registry metadata Queue publisher', () => {
  beforeEach(() => {
    for (const mock of Object.values(mocks)) mock.mockReset();
    mocks.send.mockResolvedValue(undefined);
  });

  it('publishes only the current strict envelope', async () => {
    await publishWorkshopRegistryMetadataQueueMessage({
      kind: 'request_committed',
      requestId,
    }, { delaySeconds: 10 });

    expect(mocks.send).toHaveBeenCalledExactlyOnceWith({
      schemaVersion: 1,
      data: { kind: 'request_committed', requestId },
    }, { delaySeconds: 10 });
  });

  it('reports a failed post-commit handoff while leaving the ledger pending', async () => {
    const queueFailure = new Error('Queue unavailable');
    let deferredTask: (() => Promise<void>) | undefined;
    mocks.defer.mockImplementation((task: () => Promise<void>) => {
      deferredTask = task;
    });
    mocks.send.mockRejectedValue(queueFailure);

    deferWorkshopRegistryMetadataRequest(requestId);
    await expect(deferredTask?.()).resolves.toBeUndefined();

    expect(mocks.report).toHaveBeenCalledExactlyOnceWith(
      queueFailure,
      expect.objectContaining({
        operation: 'publish_registry_metadata_request',
        workItemId: requestId,
        retryable: true,
      }),
    );
  });
});
