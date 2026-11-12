import { describe, expect, it, vi } from 'vitest';

vi.mock('@daoyuan/workshop-observability/server/reporter', () => ({ reportWorkshopFailure: vi.fn() }));

import {
  registryMetadataQueueMessageCodec,
  type RegistryMetadataQueueMessageDataV1,
} from '@daoyuan/registry/domain/metadata-queue-message';
import type { RegistryConsumerCacheRefreshTarget } from '@daoyuan/registry/domain/consumer-cache-invalidation';
import type { RegistryQueueWriteResult } from '@daoyuan/registry/server/publication/metadata-queue';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import { routeWorkshopRegistryMetadataQueueBatch } from './registry-metadata-consumer';
import { refreshWorkshopConsumerPages } from './maintenance-request';

const environment = { DAOYUAN_ENVIRONMENT: 'preview' };
const queue = 'daoyuan-workshop-preview-registry-metadata';
const requestId = '019b1022-8a8e-7a86-96e8-3d458ac39d01';
const recoveredId = '019b1022-8a8e-7a86-96e8-3d458ac39d02';

function message(data: RegistryMetadataQueueMessageDataV1, attempts = 1) {
  return {
    body: registryMetadataQueueMessageCodec.encode(data),
    attempts,
    ack: vi.fn<() => void>(),
    retry: vi.fn<() => void>(),
  };
}

function dependencies() {
  const writer = {
    recoverReadySnapshot: vi.fn<() => Promise<RegistryQueueWriteResult>>(async () => ({ status: 'unchanged' })),
    publishRequest: vi.fn<(id: string) => Promise<RegistryQueueWriteResult>>(async () => ({ status: 'unchanged' })),
    readPendingRequestIds: vi.fn<(afterRequestId?: string) => Promise<readonly string[]>>(async () => []),
  };
  const maintenance = {
    runScheduledMaintenance: vi.fn(async () => ({ action: { kind: 'none' as const, reason: 'descriptor_fresh' as const } })),
    runCardManifestReconciliation: vi.fn(async () => ({ action: { kind: 'none' as const, reason: 'current' as const } })),
  };
  return {
    writer,
    maintenance,
    values: {
      getWriter: vi.fn(() => writer),
      getMaintenanceService: () => maintenance,
      refreshConsumerPages: vi.fn(async (_target?: RegistryConsumerCacheRefreshTarget) => {}),
      sendQueueMessage: vi.fn<(data: RegistryMetadataQueueMessageDataV1) => Promise<void>>(async () => {}),
      startWikiWork: vi.fn(async () => true),
    },
  };
}

function committed(id: string, kind: 'release_published' | 'release_yanked' | 'snapshot_renewal', recovery: 'committed' | 'recovered' = 'committed'): RegistryQueueWriteResult {
  return { status: 'succeeded', requestId: id, kind, generation: '2', recovery };
}

describe('Workshop Registry Queue consumer', () => {
  it('redrives pending rows with their exact IDs and retries an interrupted send', async () => {
    const data = { kind: 'scheduled_reconciliation' } as const;
    const first = message(data);
    const retry = message(data, 2);
    const fixture = dependencies();
    fixture.writer.readPendingRequestIds.mockResolvedValue([requestId, recoveredId]);
    fixture.values.sendQueueMessage.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Queue unavailable'));

    await routeWorkshopRegistryMetadataQueueBatch({ queue, messages: [first] }, environment, fixture.values);
    expect(first.ack).not.toHaveBeenCalled();
    expect(first.retry).toHaveBeenCalledOnce();

    await routeWorkshopRegistryMetadataQueueBatch({ queue, messages: [retry] }, environment, fixture.values);
    expect(fixture.values.sendQueueMessage.mock.calls.slice(-2)).toEqual([
      [{ kind: 'request_committed', requestId }],
      [{ kind: 'request_committed', requestId: recoveredId }],
    ]);
    expect(retry.ack).toHaveBeenCalledOnce();
  });

  it('recovers the prior commit before applying a different request and scopes refresh to both', async () => {
    const pending = message({ kind: 'request_committed', requestId });
    const fixture = dependencies();
    let finishRecovery!: (result: RegistryQueueWriteResult) => void;
    const recovery = new Promise<RegistryQueueWriteResult>(resolve => { finishRecovery = resolve; });
    fixture.writer.recoverReadySnapshot.mockReturnValue(recovery);
    fixture.writer.publishRequest.mockResolvedValue(committed(requestId, 'release_yanked'));
    fixture.values.startWikiWork.mockRejectedValueOnce(new Error('Workflow API unavailable'));

    const consumed = routeWorkshopRegistryMetadataQueueBatch({ queue, messages: [pending] }, environment, fixture.values);
    expect(fixture.writer.publishRequest).not.toHaveBeenCalled();
    finishRecovery(committed(recoveredId, 'release_published', 'recovered'));
    await consumed;

    expect(fixture.writer.publishRequest).toHaveBeenCalledExactlyOnceWith(requestId);
    expect(fixture.values.refreshConsumerPages).toHaveBeenCalledExactlyOnceWith({
      kind: 'requests', requestIds: [recoveredId, requestId],
    });
    // The recovered release publication and the yank each change Wiki membership.
    expect(fixture.values.startWikiWork.mock.calls).toEqual([[recoveredId], [requestId]]);
    expect(pending.ack).toHaveBeenCalledOnce();
  });

  it('retries an interrupted cache refresh after the ledger already finalized', async () => {
    const data = { kind: 'request_committed', requestId } as const;
    const first = message(data);
    const retry = message(data, 2);
    const fixture = dependencies();
    fixture.writer.publishRequest.mockResolvedValueOnce(committed(requestId, 'release_published'));
    const refreshError = await refreshWorkshopConsumerPages(async () => {
      throw new Error('private internal dispatch failure');
    }, {
      DAOYUAN_ENVIRONMENT: 'preview',
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
      DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: 'cHJldmlldy1tZXRhZGF0YS1jb25zdW1lci1zZWNyZXQ',
    }).catch(error => error);
    fixture.values.refreshConsumerPages.mockRejectedValueOnce(refreshError);

    await routeWorkshopRegistryMetadataQueueBatch({ queue, messages: [first] }, environment, fixture.values);
    expect(first.retry).toHaveBeenCalledOnce();
    expect(first.ack).not.toHaveBeenCalled();
    expect(reportWorkshopFailure).toHaveBeenCalledWith(refreshError, expect.objectContaining({
      operation: 'consume_registry_metadata_refresh',
      workItemId: requestId,
      errorProjection: {
        kind: 'WorkshopCloudflareMaintenanceRequestError',
        code: 'WORKSHOP_CLOUDFLARE_MAINTENANCE_REQUEST_FAILED',
        reason: 'dispatch_failed',
      },
    }));

    await routeWorkshopRegistryMetadataQueueBatch({ queue, messages: [retry] }, environment, fixture.values);
    expect(fixture.values.refreshConsumerPages).toHaveBeenLastCalledWith();
    expect(retry.ack).toHaveBeenCalledOnce();
  });

  it('keeps renewal from invalidating content while explicit catalog reconciliation refreshes it', async () => {
    const fixture = dependencies();
    fixture.writer.recoverReadySnapshot.mockResolvedValueOnce(committed(recoveredId, 'snapshot_renewal', 'recovered'));
    const scheduled = message({ kind: 'scheduled_reconciliation' });

    await routeWorkshopRegistryMetadataQueueBatch({ queue, messages: [scheduled] }, environment, fixture.values);
    expect(fixture.maintenance.runScheduledMaintenance).toHaveBeenCalledOnce();
    expect(fixture.values.refreshConsumerPages).not.toHaveBeenCalled();

    const explicit = message({ kind: 'card_manifest_reconciliation' });
    await routeWorkshopRegistryMetadataQueueBatch({ queue, messages: [explicit] }, environment, fixture.values);
    expect(fixture.maintenance.runCardManifestReconciliation).toHaveBeenCalledOnce();
    expect(fixture.values.refreshConsumerPages).toHaveBeenCalledExactlyOnceWith();
  });

  it('leaves unrelated queues untouched and retries malformed messages before loading the writer', async () => {
    const fixture = dependencies();
    const valid = message({ kind: 'scheduled_reconciliation' });
    await expect(routeWorkshopRegistryMetadataQueueBatch({ queue: 'another-queue', messages: [valid] }, environment, fixture.values))
      .resolves.toBe(false);
    expect(valid.ack).not.toHaveBeenCalled();

    const malformed = { ...valid, body: { schemaVersion: 0, data: { kind: 'legacy' } } };
    await routeWorkshopRegistryMetadataQueueBatch({ queue, messages: [malformed] }, environment, fixture.values);
    expect(malformed.retry).toHaveBeenCalledExactlyOnceWith({ delaySeconds: 60 });
    expect(malformed.ack).not.toHaveBeenCalled();
    expect(fixture.values.getWriter).not.toHaveBeenCalled();
  });
});
