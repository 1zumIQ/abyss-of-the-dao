import { describe, expect, it, vi } from 'vitest';

vi.mock('@daoyuan/workshop-observability/server/reporter', () => ({ reportWorkshopFailure: vi.fn() }));

import {
  registryMetadataQueueMessageCodec,
  type RegistryMetadataQueueMessageDataV1,
} from '@daoyuan/registry/domain/metadata-queue-message';
import type { RegistryQueueWriteResult } from '@daoyuan/registry/server/publication/metadata-queue';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import { routeWorkshopRegistryMetadataQueueBatch } from './registry-metadata-consumer';
import { refreshWorkshopConsumerPages } from './maintenance-request';

const environment = { DAOYUAN_ENVIRONMENT: 'preview' };
const queue = 'daoyuan-workshop-preview-registry-metadata';
const requestId = '019b1022-8a8e-7a86-96e8-3d458ac39d01';

function message(data: RegistryMetadataQueueMessageDataV1) {
  return {
    id: 'queue-message-1',
    body: registryMetadataQueueMessageCodec.encode(data),
    attempts: 1,
    ack: vi.fn<() => void>(),
    retry: vi.fn<() => void>(),
  };
}

function bindings() {
  const writer = {
    recoverReadySnapshot: vi.fn<() => Promise<RegistryQueueWriteResult>>(async () => ({ status: 'unchanged' })),
    publishRequest: vi.fn<(id: string) => Promise<RegistryQueueWriteResult>>(async () => ({ status: 'unchanged' })),
    readPendingRequestIds: vi.fn<(afterRequestId?: string) => Promise<readonly string[]>>(async () => []),
  };
  return {
    writer,
    values: {
      getWriter: vi.fn(() => writer),
      getMaintenanceService: () => ({
        runScheduledMaintenance: async () => ({ action: { kind: 'none' as const, reason: 'descriptor_fresh' as const } }),
        runCardManifestReconciliation: async () => ({ action: { kind: 'none' as const, reason: 'current' as const } }),
      }),
      refreshConsumerPages: vi.fn(async () => {}),
      sendQueueMessage: vi.fn(async () => {}),
      startWikiWork: vi.fn(async () => true),
    },
  };
}

describe('Workshop Registry Queue delivery', () => {
  it('reports a failed consumer page refresh with its maintenance request failure', async () => {
    const pending = message({ kind: 'request_committed', requestId });
    const fixture = bindings();
    fixture.writer.publishRequest.mockResolvedValueOnce({
      status: 'succeeded', requestId, kind: 'release_published', generation: '2', recovery: 'committed',
    });
    const refreshError = await refreshWorkshopConsumerPages(async () => {
      throw new Error('private internal dispatch failure');
    }, {
      DAOYUAN_ENVIRONMENT: 'preview',
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
      DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: 'cHJldmlldy1tZXRhZGF0YS1jb25zdW1lci1zZWNyZXQ',
    }).catch(error => error);
    fixture.values.refreshConsumerPages.mockRejectedValueOnce(refreshError);

    await expect(routeWorkshopRegistryMetadataQueueBatch({ queue, messages: [pending] }, environment, fixture.values))
      .resolves.toBe(true);
    expect(pending.retry).toHaveBeenCalledOnce();
    expect(pending.ack).not.toHaveBeenCalled();
    expect(reportWorkshopFailure).toHaveBeenCalledWith(refreshError, expect.objectContaining({
      operation: 'consume_registry_metadata_refresh',
      workItemId: requestId,
      errorProjection: {
        kind: 'WorkshopCloudflareMaintenanceRequestError',
        code: 'WORKSHOP_CLOUDFLARE_MAINTENANCE_REQUEST_FAILED',
        reason: 'dispatch_failed',
      },
    }));
  });

  it('leaves unrelated queues untouched', async () => {
    const fixture = bindings();
    const valid = message({ kind: 'scheduled_reconciliation' });
    await expect(routeWorkshopRegistryMetadataQueueBatch({ queue: 'another-queue', messages: [valid] }, environment, fixture.values))
      .resolves.toBe(false);
    expect(valid.ack).not.toHaveBeenCalled();
    expect(valid.retry).not.toHaveBeenCalled();
    expect(fixture.values.getWriter).not.toHaveBeenCalled();
  });
});
