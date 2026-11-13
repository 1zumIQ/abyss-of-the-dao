import { describe, expect, it, vi } from 'vitest';

vi.mock('@daoyuan/workshop-observability/server/reporter', () => ({ reportWorkshopFailure: vi.fn() }));

import {
  registryMetadataQueueMessageCodec,
  type RegistryMetadataQueueMessageDataV1,
} from '@daoyuan/registry/domain/metadata-queue-message';
import type { RegistryConsumerCacheRefreshTarget } from '@daoyuan/registry/domain/consumer-cache-invalidation';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import { consumeRegistryMetadataQueueBatch } from './metadata-queue-consumer';
import type { RegistryQueueWriteResult } from './metadata-queue';

const requestId = '019b1022-8a8e-7a86-96e8-3d458ac39d01';
const recoveredId = '019b1022-8a8e-7a86-96e8-3d458ac39d02';
const refreshFailure = { kind: 'ConsumerPageRefreshFailure', code: 'REFRESH_FAILED' };

function message(data: RegistryMetadataQueueMessageDataV1, attempts = 1) {
  return {
    body: registryMetadataQueueMessageCodec.encode(data),
    attempts,
    ack: vi.fn<() => void>(),
    retry: vi.fn<(options: { delaySeconds: number }) => void>(),
  };
}

function bindings() {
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
      projectRefreshFailure: vi.fn((_error: unknown) => refreshFailure),
      sendQueueMessage: vi.fn<(data: RegistryMetadataQueueMessageDataV1) => Promise<void>>(async () => {}),
      startWikiWork: vi.fn(async () => true),
    },
  };
}

function committed(id: string, kind: 'release_published' | 'release_yanked' | 'snapshot_renewal', recovery: 'committed' | 'recovered' = 'committed'): RegistryQueueWriteResult {
  return { status: 'succeeded', requestId: id, kind, generation: '2', recovery };
}

describe('Registry Queue consumer', () => {
  it('redrives pending rows with their exact IDs and retries an interrupted send', async () => {
    const data = { kind: 'scheduled_reconciliation' } as const;
    const first = message(data);
    const retry = message(data, 2);
    const fixture = bindings();
    fixture.writer.readPendingRequestIds.mockResolvedValue([requestId, recoveredId]);
    fixture.values.sendQueueMessage.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Queue unavailable'));

    await consumeRegistryMetadataQueueBatch([first], fixture.values);
    expect(first.ack).not.toHaveBeenCalled();
    expect(first.retry).toHaveBeenCalledOnce();

    await consumeRegistryMetadataQueueBatch([retry], fixture.values);
    expect(fixture.values.sendQueueMessage.mock.calls.slice(-2)).toEqual([
      [{ kind: 'request_committed', requestId }],
      [{ kind: 'request_committed', requestId: recoveredId }],
    ]);
    expect(retry.ack).toHaveBeenCalledOnce();
  });

  it('recovers the prior commit before applying a different request and scopes refresh to both', async () => {
    const pending = message({ kind: 'request_committed', requestId });
    const fixture = bindings();
    let finishRecovery!: (result: RegistryQueueWriteResult) => void;
    const recovery = new Promise<RegistryQueueWriteResult>(resolve => { finishRecovery = resolve; });
    fixture.writer.recoverReadySnapshot.mockReturnValue(recovery);
    fixture.writer.publishRequest.mockResolvedValue(committed(requestId, 'release_yanked'));
    fixture.values.startWikiWork.mockRejectedValueOnce(new Error('Workflow API unavailable'));

    const consumed = consumeRegistryMetadataQueueBatch([pending], fixture.values);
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
    const fixture = bindings();
    fixture.writer.publishRequest.mockResolvedValueOnce(committed(requestId, 'release_published'));
    const refreshError = new Error('consumer page refresh failed');
    fixture.values.refreshConsumerPages.mockRejectedValueOnce(refreshError);

    await consumeRegistryMetadataQueueBatch([first], fixture.values);
    expect(first.retry).toHaveBeenCalledOnce();
    expect(first.ack).not.toHaveBeenCalled();
    expect(fixture.values.projectRefreshFailure).toHaveBeenCalledExactlyOnceWith(refreshError);
    expect(reportWorkshopFailure).toHaveBeenCalledWith(refreshError, expect.objectContaining({
      operation: 'consume_registry_metadata_refresh',
      workItemId: requestId,
      errorProjection: refreshFailure,
    }));

    await consumeRegistryMetadataQueueBatch([retry], fixture.values);
    expect(fixture.values.refreshConsumerPages).toHaveBeenLastCalledWith();
    expect(retry.ack).toHaveBeenCalledOnce();
  });

  it('keeps renewal from invalidating content while explicit catalog reconciliation refreshes it', async () => {
    const fixture = bindings();
    fixture.writer.recoverReadySnapshot.mockResolvedValueOnce(committed(recoveredId, 'snapshot_renewal', 'recovered'));
    const scheduled = message({ kind: 'scheduled_reconciliation' });

    await consumeRegistryMetadataQueueBatch([scheduled], fixture.values);
    expect(fixture.maintenance.runScheduledMaintenance).toHaveBeenCalledOnce();
    expect(fixture.values.refreshConsumerPages).not.toHaveBeenCalled();

    const explicit = message({ kind: 'card_manifest_reconciliation' });
    await consumeRegistryMetadataQueueBatch([explicit], fixture.values);
    expect(fixture.maintenance.runCardManifestReconciliation).toHaveBeenCalledOnce();
    expect(fixture.values.refreshConsumerPages).toHaveBeenCalledExactlyOnceWith();
  });

  it('retries malformed messages before loading the writer', async () => {
    const fixture = bindings();
    const malformed = {
      ...message({ kind: 'scheduled_reconciliation' }),
      body: { schemaVersion: 0, data: { kind: 'legacy' } },
    };
    await consumeRegistryMetadataQueueBatch([malformed], fixture.values);
    expect(malformed.retry).toHaveBeenCalledExactlyOnceWith({ delaySeconds: 60 });
    expect(malformed.ack).not.toHaveBeenCalled();
    expect(fixture.values.getWriter).not.toHaveBeenCalled();
  });
});
