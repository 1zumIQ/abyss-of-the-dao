import { createResponseStoreCacheHandler } from '#test/response-store';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  report: vi.fn(),
}));

vi.mock('@daoyuan/workshop-observability/server/reporter', () => ({
  reportWorkshopFailure: mocks.report,
}));

import { registryMetadataQueueMessageCodec } from '@daoyuan/registry/domain';
import type { RegistryConsumerCacheRefreshTarget } from '@daoyuan/registry/domain/consumer-cache-invalidation';
import type {
  RegistryMaintenanceExecutionV1,
} from '@daoyuan/registry/server/publication/maintenance';
import type {
  RegistryMetadataQueueDrainResult,
} from '@daoyuan/registry/server/publication/metadata-queue';

import {
  routeWorkshopRegistryMetadataQueueBatch,
} from './registry-metadata-consumer';
import {
  refreshWorkshopConsumerPages,
} from './maintenance-request';
import type {
  WorkshopCloudflareQueueBatch,
  WorkshopCloudflareQueueMessage,
} from './queue-consumer';

const requestId = '019b1022-8a8e-7a86-96e8-3d458ac39d01';
const nextRequestId = '019b1022-8a8e-7a86-96e8-3d458ac39d02';
const thirdRequestId = '019b1022-8a8e-7a86-96e8-3d458ac39d03';
const fourthRequestId = '019b1022-8a8e-7a86-96e8-3d458ac39d04';
const actionRequestId = '019b1022-8a8e-7a86-96e8-3d458ac39d05';
const previewQueue = 'daoyuan-workshop-preview-registry-metadata';

function queueMessage(body: unknown, attempts = 1): WorkshopCloudflareQueueMessage & {
  ack: ReturnType<typeof vi.fn<() => void>>;
  retry: ReturnType<typeof vi.fn<(
    options?: Readonly<{ delaySeconds?: number }>,
  ) => void>>;
} {
  return {
    body,
    attempts,
    ack: vi.fn<() => void>(),
    retry: vi.fn<(
      options?: Readonly<{ delaySeconds?: number }>,
    ) => void>(),
  };
}

function batch(
  message: WorkshopCloudflareQueueMessage,
  queue = previewQueue,
): WorkshopCloudflareQueueBatch {
  return { queue, messages: [message] };
}

function dependencies() {
  const cachedPages = new Map([['/workshop', 'Cached public directory']]);
  const drainer = {
    drainNextMetadataRequest: vi.fn<
      () => Promise<RegistryMetadataQueueDrainResult>
    >(async () => ({ status: 'empty' })),
  };
  const maintenance = {
    runCardManifestReconciliation: vi.fn<
      () => Promise<RegistryMaintenanceExecutionV1>
    >(async () => ({
      initialDrain: { succeededCount: 0, recoveredCount: 0, hasMore: false, hasContentChanges: false, requestIds: [] },
      action: { kind: 'none' as const, reason: 'current' as const },
    })),
    runScheduledMaintenance: vi.fn<
      () => Promise<RegistryMaintenanceExecutionV1>
    >(async () => ({
      initialDrain: { succeededCount: 0, recoveredCount: 0, hasMore: false, hasContentChanges: false, requestIds: [] },
      action: { kind: 'none' as const, reason: 'descriptor_fresh' as const },
    })),
  };
  return {
    cachedPages,
    drainer,
    maintenance,
    values: {
      getDrainer: vi.fn(() => drainer),
      getMaintenanceService: vi.fn(() => maintenance),
      refreshConsumerPages: vi.fn(async (_target?: RegistryConsumerCacheRefreshTarget) => { cachedPages.clear(); }),
      sendQueueMessage: vi.fn(async () => undefined),
      now: () => Date.parse('2026-08-27T00:00:00.000Z'),
    },
  };
}

describe('Workshop Registry metadata Queue consumer', () => {
  beforeEach(() => {
    mocks.report.mockReset();
  });

  it.each<RegistryMaintenanceExecutionV1['action']>([
    { kind: 'none', reason: 'descriptor_fresh' },
    { kind: 'none', reason: 'registry_empty' },
    { kind: 'snapshot_renewal', requestId, generation: '2', recovery: 'committed' },
  ])('retains cached pages after an unchanged scheduled check: %j', async (action) => {
    const message = queueMessage(registryMetadataQueueMessageCodec.encode({
      kind: 'scheduled_reconciliation',
    }));
    const fixture = dependencies();
    fixture.maintenance.runScheduledMaintenance.mockResolvedValue({
      initialDrain: {
        succeededCount: 0, recoveredCount: 0, hasMore: false, hasContentChanges: false, requestIds: [],
      },
      action,
    });

    await routeWorkshopRegistryMetadataQueueBatch(
      batch(message), { DAOYUAN_ENVIRONMENT: 'preview' }, fixture.values,
    );

    expect(fixture.cachedPages.get('/workshop')).toBe('Cached public directory');
    expect(message.ack).toHaveBeenCalledOnce();
    expect(message.retry).not.toHaveBeenCalled();
  });

  it('retains cached pages when a scheduled check only drains an existing renewal', async () => {
    const message = queueMessage(registryMetadataQueueMessageCodec.encode({
      kind: 'scheduled_reconciliation',
    }));
    const fixture = dependencies();
    fixture.maintenance.runScheduledMaintenance.mockResolvedValue({
      initialDrain: {
        succeededCount: 1, recoveredCount: 1, hasMore: false,
        hasContentChanges: false, requestIds: [requestId],
      },
      action: { kind: 'none', reason: 'descriptor_fresh' },
    });

    await routeWorkshopRegistryMetadataQueueBatch(
      batch(message), { DAOYUAN_ENVIRONMENT: 'preview' }, fixture.values,
    );

    expect(fixture.cachedPages.has('/workshop')).toBe(true);
    expect(message.ack).toHaveBeenCalledOnce();
  });

  it('retries a failed scheduled refresh even when the committed content is current on redelivery', async () => {
    const body = registryMetadataQueueMessageCodec.encode({
      kind: 'scheduled_reconciliation',
    });
    const firstDelivery = queueMessage(body);
    const redelivery = queueMessage(body, 2);
    const fixture = dependencies();
    fixture.maintenance.runScheduledMaintenance.mockResolvedValueOnce({
      initialDrain: {
        succeededCount: 1, recoveredCount: 0, hasMore: false, hasContentChanges: true, requestIds: [requestId],
      },
      action: { kind: 'none', reason: 'descriptor_fresh' },
    });
    const purge = vi.fn(async () => {
      fixture.cachedPages.clear();
      return { backingStoreUpdated: true, edgePurgeAccepted: true };
    }).mockResolvedValueOnce({
      backingStoreUpdated: true, edgePurgeAccepted: false,
    });
    fixture.values.refreshConsumerPages.mockImplementation(() =>
      createResponseStoreCacheHandler(purge).revalidateTag('workshop-consumer', { expire: 0 }));

    await routeWorkshopRegistryMetadataQueueBatch(
      batch(firstDelivery), { DAOYUAN_ENVIRONMENT: 'preview' }, fixture.values,
    );
    expect(fixture.cachedPages.has('/workshop')).toBe(true);
    expect(firstDelivery.ack).not.toHaveBeenCalled();
    expect(firstDelivery.retry).toHaveBeenCalledOnce();

    await routeWorkshopRegistryMetadataQueueBatch(
      batch(redelivery), { DAOYUAN_ENVIRONMENT: 'preview' }, fixture.values,
    );
    expect(fixture.cachedPages.has('/workshop')).toBe(false);
    expect(redelivery.ack).toHaveBeenCalledOnce();
    expect(redelivery.retry).not.toHaveBeenCalled();
  });

  it('refreshes on redelivery after maintenance committed content but failed before returning its summary', async () => {
    const body = registryMetadataQueueMessageCodec.encode({
      kind: 'scheduled_reconciliation',
    });
    const firstDelivery = queueMessage(body);
    const redelivery = queueMessage(body, 2);
    const fixture = dependencies();
    fixture.maintenance.runScheduledMaintenance.mockRejectedValueOnce(
      new Error('Later drain failed after an earlier content request committed'),
    );

    await routeWorkshopRegistryMetadataQueueBatch(
      batch(firstDelivery), { DAOYUAN_ENVIRONMENT: 'preview' }, fixture.values,
    );
    expect(fixture.cachedPages.has('/workshop')).toBe(true);
    expect(firstDelivery.ack).not.toHaveBeenCalled();
    expect(firstDelivery.retry).toHaveBeenCalledOnce();

    await routeWorkshopRegistryMetadataQueueBatch(
      batch(redelivery), { DAOYUAN_ENVIRONMENT: 'preview' }, fixture.values,
    );
    expect(fixture.cachedPages.has('/workshop')).toBe(false);
    expect(redelivery.ack).toHaveBeenCalledOnce();
  });

  it('keeps explicit reconciliation able to invalidate already-current pages', async () => {
    const message = queueMessage(registryMetadataQueueMessageCodec.encode({
      kind: 'card_manifest_reconciliation',
    }));
    const fixture = dependencies();

    await routeWorkshopRegistryMetadataQueueBatch(
      batch(message), { DAOYUAN_ENVIRONMENT: 'preview' }, fixture.values,
    );

    expect(fixture.cachedPages.has('/workshop')).toBe(false);
    expect(fixture.values.refreshConsumerPages).toHaveBeenCalledExactlyOnceWith(
      undefined,
    );
    expect(message.ack).toHaveBeenCalledOnce();
  });

  it('leaves unrelated Queue batches untouched without loading Registry runtime', async () => {
    const message = queueMessage({ ignored: true });
    const fixture = dependencies();

    await expect(routeWorkshopRegistryMetadataQueueBatch(
      batch(message, 'daoyuan-workshop-preview-asset-expiry'),
      { DAOYUAN_ENVIRONMENT: 'preview' },
      fixture.values,
    )).resolves.toBe(false);

    expect(fixture.values.getDrainer).not.toHaveBeenCalled();
    expect(fixture.values.getMaintenanceService).not.toHaveBeenCalled();
    expect(message.ack).not.toHaveBeenCalled();
    expect(message.retry).not.toHaveBeenCalled();
  });

  it('drains one committed request and hands backlog to a continuation message', async () => {
    const message = queueMessage(registryMetadataQueueMessageCodec.encode({
      kind: 'request_committed',
      requestId,
    }));
    const fixture = dependencies();
    fixture.drainer.drainNextMetadataRequest.mockResolvedValue({
      status: 'succeeded',
      requestId,
      kind: 'package_withdrawn',
      generation: '2',
      changed: true,
      recovery: 'committed',
      hasMore: true,
    });

    await expect(routeWorkshopRegistryMetadataQueueBatch(
      batch(message),
      { DAOYUAN_ENVIRONMENT: 'preview' },
      fixture.values,
    )).resolves.toBe(true);

    expect(fixture.drainer.drainNextMetadataRequest).toHaveBeenCalledOnce();
    expect(fixture.values.refreshConsumerPages).toHaveBeenCalledOnce();
    expect(fixture.values.refreshConsumerPages).toHaveBeenCalledWith({ kind: 'requests', requestIds: [requestId] });
    expect(fixture.values.sendQueueMessage).toHaveBeenCalledExactlyOnceWith({
      kind: 'continuation',
    });
    expect(message.ack).toHaveBeenCalledOnce();
    expect(message.retry).not.toHaveBeenCalled();
  });

  it('uses the named scope when a first-delivery request wake-up finds the FIFO empty', async () => {
    const message = queueMessage(registryMetadataQueueMessageCodec.encode({
      kind: 'request_committed',
      requestId,
    }));
    const fixture = dependencies();

    await routeWorkshopRegistryMetadataQueueBatch(
      batch(message), { DAOYUAN_ENVIRONMENT: 'preview' }, fixture.values,
    );

    expect(fixture.values.refreshConsumerPages).toHaveBeenCalledExactlyOnceWith({
      kind: 'requests', requestIds: [requestId],
    });
    expect(message.ack).toHaveBeenCalledOnce();
    expect(message.retry).not.toHaveBeenCalled();
  });

  it.each<RegistryMetadataQueueDrainResult>([
    {
      status: 'succeeded',
      requestId,
      kind: 'publisher_profile_changed',
      generation: '3',
      changed: true,
      recovery: 'committed',
      hasMore: false,
    },
    { status: 'empty' },
  ])('uses a full refresh when redelivery finds $status after an earlier drained request', async (redeliveryDrain) => {
    const body = registryMetadataQueueMessageCodec.encode({
      kind: 'request_committed',
      requestId,
    });
    const firstDelivery = queueMessage(body);
    const redelivery = queueMessage(body, 2);
    const fixture = dependencies();
    const maintenanceFailure = await refreshWorkshopConsumerPages(
      async () => {
        throw new Error('private internal dispatch failure');
      },
      {
        DAOYUAN_ENVIRONMENT: 'preview',
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
        DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET:
          'cHJldmlldy1tZXRhZGF0YS1jb25zdW1lci1zZWNyZXQ',
      },
    ).then(() => null, error => error);
    fixture.drainer.drainNextMetadataRequest
      .mockResolvedValueOnce({
        status: 'succeeded',
        requestId: nextRequestId,
        kind: 'package_withdrawn',
        generation: '2',
        changed: true,
        recovery: 'committed',
        hasMore: true,
      })
      .mockResolvedValueOnce(redeliveryDrain);
    fixture.values.refreshConsumerPages
      .mockRejectedValueOnce(maintenanceFailure)
      .mockResolvedValueOnce(undefined);

    await routeWorkshopRegistryMetadataQueueBatch(
      batch(firstDelivery),
      { DAOYUAN_ENVIRONMENT: 'preview' },
      fixture.values,
    );
    await routeWorkshopRegistryMetadataQueueBatch(
      batch(redelivery),
      { DAOYUAN_ENVIRONMENT: 'preview' },
      fixture.values,
    );

    expect(fixture.drainer.drainNextMetadataRequest).toHaveBeenCalledTimes(2);
    expect(fixture.values.refreshConsumerPages).toHaveBeenCalledTimes(2);
    expect(fixture.values.refreshConsumerPages).toHaveBeenNthCalledWith(1, {
      kind: 'requests', requestIds: [nextRequestId],
    });
    expect(fixture.values.refreshConsumerPages).toHaveBeenNthCalledWith(2, undefined);
    expect(firstDelivery.retry).toHaveBeenCalledExactlyOnceWith({
      delaySeconds: 60,
    });
    expect(firstDelivery.ack).not.toHaveBeenCalled();
    expect(redelivery.ack).toHaveBeenCalledOnce();
    expect(redelivery.retry).not.toHaveBeenCalled();
    expect(mocks.report).toHaveBeenCalledWith(
      maintenanceFailure,
      expect.objectContaining({
        operation: 'consume_registry_metadata_refresh',
        workItemId: requestId,
        attempt: 1,
        errorProjection: {
          kind: 'WorkshopCloudflareMaintenanceRequestError',
          code: 'WORKSHOP_CLOUDFLARE_MAINTENANCE_REQUEST_FAILED',
          reason: 'dispatch_failed',
        },
      }),
    );
  });

  it('retries a held ledger lease at its exact expiry', async () => {
    const message = queueMessage(registryMetadataQueueMessageCodec.encode({
      kind: 'continuation',
    }));
    const fixture = dependencies();
    fixture.drainer.drainNextMetadataRequest.mockResolvedValue({
      status: 'blocked',
      requestId,
      kind: 'package_withdrawn',
      reason: 'active_writer',
      leaseExpiresAt: '2026-08-27T00:00:05.001Z',
    });

    await routeWorkshopRegistryMetadataQueueBatch(
      batch(message),
      { DAOYUAN_ENVIRONMENT: 'preview' },
      fixture.values,
    );

    expect(message.retry).toHaveBeenCalledExactlyOnceWith({ delaySeconds: 6 });
    expect(message.ack).not.toHaveBeenCalled();
  });

  it('refreshes a recovered metadata commit even when changed is false', async () => {
    const message = queueMessage(registryMetadataQueueMessageCodec.encode({ kind: 'continuation' }));
    const fixture = dependencies();
    fixture.drainer.drainNextMetadataRequest.mockResolvedValue({
      status: 'succeeded', requestId, kind: 'publisher_profile_changed',
      generation: '2', changed: false, recovery: 'recovered', hasMore: false,
    });

    await routeWorkshopRegistryMetadataQueueBatch(
      batch(message), { DAOYUAN_ENVIRONMENT: 'preview' }, fixture.values,
    );

    expect(fixture.values.refreshConsumerPages).toHaveBeenCalledExactlyOnceWith({ kind: 'requests', requestIds: [requestId] });
    expect(message.ack).toHaveBeenCalledOnce();
  });

  it.each(['request_committed', 'continuation'] as const)(
    'preserves the earlier lost refresh when a redelivered %s drains another request',
    async (kind) => {
      const message = queueMessage(registryMetadataQueueMessageCodec.encode(
        kind === 'request_committed' ? { kind, requestId } : { kind },
      ), 2);
      const fixture = dependencies();
      fixture.drainer.drainNextMetadataRequest.mockResolvedValue({
        status: 'succeeded', requestId: nextRequestId, kind: 'package_withdrawn',
        generation: '3', changed: true, recovery: 'committed', hasMore: false,
      });

      await routeWorkshopRegistryMetadataQueueBatch(
        batch(message), { DAOYUAN_ENVIRONMENT: 'preview' }, fixture.values,
      );

      expect(fixture.values.refreshConsumerPages).toHaveBeenCalledExactlyOnceWith(
        undefined,
      );
      expect(message.ack).toHaveBeenCalledOnce();
      expect(message.retry).not.toHaveBeenCalled();
    },
  );

  it('scopes scheduled maintenance to content drains without treating descriptor renewal as content', async () => {
    const message = queueMessage(registryMetadataQueueMessageCodec.encode({ kind: 'scheduled_reconciliation' }));
    const fixture = dependencies();
    fixture.maintenance.runScheduledMaintenance.mockResolvedValue({
      initialDrain: {
        succeededCount: 4, recoveredCount: 1, hasMore: false,
        hasContentChanges: true,
        requestIds: [requestId, nextRequestId, thirdRequestId, fourthRequestId],
      },
      action: {
        kind: 'snapshot_renewal', requestId: actionRequestId,
        generation: '5', recovery: 'committed',
      },
    });

    await routeWorkshopRegistryMetadataQueueBatch(
      batch(message), { DAOYUAN_ENVIRONMENT: 'preview' }, fixture.values,
    );

    expect(fixture.values.refreshConsumerPages).toHaveBeenCalledExactlyOnceWith({
      kind: 'requests',
      requestIds: [requestId, nextRequestId, thirdRequestId, fourthRequestId],
    });
    expect(message.ack).toHaveBeenCalledOnce();
  });

  it('uses a full recovery refresh when scheduled redelivery no longer knows earlier committed requests', async () => {
    const message = queueMessage(registryMetadataQueueMessageCodec.encode({ kind: 'scheduled_reconciliation' }), 2);
    const fixture = dependencies();
    fixture.maintenance.runScheduledMaintenance.mockResolvedValue({
      initialDrain: {
        succeededCount: 1, recoveredCount: 0, hasMore: false,
        hasContentChanges: true, requestIds: [nextRequestId],
      },
      action: { kind: 'none', reason: 'descriptor_fresh' },
    });

    await routeWorkshopRegistryMetadataQueueBatch(
      batch(message), { DAOYUAN_ENVIRONMENT: 'preview' }, fixture.values,
    );

    expect(fixture.values.refreshConsumerPages).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(message.ack).toHaveBeenCalledOnce();
  });

  it('acknowledges a terminal ledger failure after reporting its lineage', async () => {
    const message = queueMessage(registryMetadataQueueMessageCodec.encode({
      kind: 'request_committed',
      requestId,
    }));
    const fixture = dependencies();
    const cause = new Error('R2 upload rejected', { cause: new TypeError('Provider disconnected') });
    fixture.drainer.drainNextMetadataRequest.mockResolvedValue({
      status: 'failed',
      cause,
      requestId,
      kind: 'package_withdrawn',
      failure: {
        code: 'REGISTRY_PUBLICATION_FAILED',
        phase: 'publish_objects',
        retryable: false,
      },
    });

    await routeWorkshopRegistryMetadataQueueBatch(
      batch(message),
      { DAOYUAN_ENVIRONMENT: 'preview' },
      fixture.values,
    );

    expect(message.ack).toHaveBeenCalledOnce();
    expect(message.retry).not.toHaveBeenCalled();
    expect(mocks.report).toHaveBeenCalledWith(
      expect.objectContaining({ cause }),
      expect.objectContaining({
        operation: 'consume_registry_metadata_terminal_failure',
        workItemId: requestId,
        retryable: false,
        errorProjection: { kind: 'RegistryMetadataPublicationFailure', code: 'REGISTRY_PUBLICATION_FAILED', phase: 'publish_objects', retryable: false },
      }),
    );
  });

  it('runs CardManifest drift only for its reconciliation message', async () => {
    const message = queueMessage(registryMetadataQueueMessageCodec.encode({
      kind: 'card_manifest_reconciliation',
    }));
    const fixture = dependencies();
    fixture.maintenance.runCardManifestReconciliation.mockResolvedValue({
      initialDrain: { succeededCount: 0, recoveredCount: 0, hasMore: false, hasContentChanges: false, requestIds: [] },
      action: {
        kind: 'card_manifests_changed',
        requestId,
        generation: '2',
        recovery: 'committed',
      },
    });

    await routeWorkshopRegistryMetadataQueueBatch(
      batch(message),
      { DAOYUAN_ENVIRONMENT: 'preview' },
      fixture.values,
    );

    expect(
      fixture.maintenance.runCardManifestReconciliation,
    ).toHaveBeenCalledOnce();
    expect(fixture.maintenance.runScheduledMaintenance).not.toHaveBeenCalled();
    expect(fixture.values.refreshConsumerPages).toHaveBeenCalledOnce();
    expect(message.ack).toHaveBeenCalledOnce();
  });

  it('refreshes Consumer Pages again before acknowledging redelivered drift reconciliation', async () => {
    const body = registryMetadataQueueMessageCodec.encode({
      kind: 'card_manifest_reconciliation',
    });
    const firstDelivery = queueMessage(body);
    const redelivery = queueMessage(body, 2);
    const fixture = dependencies();
    fixture.maintenance.runCardManifestReconciliation
      .mockResolvedValueOnce({
        initialDrain: { succeededCount: 0, recoveredCount: 0, hasMore: false, hasContentChanges: false, requestIds: [] },
        action: {
          kind: 'card_manifests_changed',
          requestId,
          generation: '2',
          recovery: 'committed',
        },
      })
      .mockResolvedValueOnce({
        initialDrain: { succeededCount: 0, recoveredCount: 0, hasMore: false, hasContentChanges: false, requestIds: [] },
        action: { kind: 'none', reason: 'current' },
      });
    fixture.values.refreshConsumerPages
      .mockRejectedValueOnce(new Error('cache refresh unavailable'))
      .mockResolvedValueOnce(undefined);

    await routeWorkshopRegistryMetadataQueueBatch(
      batch(firstDelivery),
      { DAOYUAN_ENVIRONMENT: 'preview' },
      fixture.values,
    );
    await routeWorkshopRegistryMetadataQueueBatch(
      batch(redelivery),
      { DAOYUAN_ENVIRONMENT: 'preview' },
      fixture.values,
    );

    expect(
      fixture.maintenance.runCardManifestReconciliation,
    ).toHaveBeenCalledTimes(2);
    expect(fixture.values.refreshConsumerPages).toHaveBeenCalledTimes(2);
    expect(firstDelivery.retry).toHaveBeenCalledExactlyOnceWith({
      delaySeconds: 60,
    });
    expect(firstDelivery.ack).not.toHaveBeenCalled();
    expect(redelivery.ack).toHaveBeenCalledOnce();
    expect(redelivery.retry).not.toHaveBeenCalled();
  });

  it('keeps scheduled reconciliation on the renewal path until backlog is empty', async () => {
    const message = queueMessage(registryMetadataQueueMessageCodec.encode({
      kind: 'scheduled_reconciliation',
    }));
    const fixture = dependencies();
    fixture.maintenance.runScheduledMaintenance.mockResolvedValue({
      initialDrain: {
        succeededCount: 4, recoveredCount: 1, hasMore: true,
        hasContentChanges: true,
        requestIds: [requestId, nextRequestId, thirdRequestId, fourthRequestId],
      },
      action: { kind: 'none', reason: 'backlog_remaining' },
    });
    fixture.values.sendQueueMessage.mockImplementationOnce(async () => {
      expect(fixture.cachedPages.has('/workshop')).toBe(false);
      expect(message.ack).not.toHaveBeenCalled();
    });

    await routeWorkshopRegistryMetadataQueueBatch(
      batch(message),
      { DAOYUAN_ENVIRONMENT: 'preview' },
      fixture.values,
    );

    expect(fixture.maintenance.runScheduledMaintenance).toHaveBeenCalledOnce();
    expect(
      fixture.maintenance.runCardManifestReconciliation,
    ).not.toHaveBeenCalled();
    expect(fixture.values.refreshConsumerPages).toHaveBeenCalledOnce();
    expect(fixture.values.sendQueueMessage).toHaveBeenCalledExactlyOnceWith({
      kind: 'scheduled_reconciliation',
    });
    expect(message.ack).toHaveBeenCalledOnce();
  });

  it('retries malformed current-only envelopes without acknowledging them', async () => {
    const message = queueMessage({ schemaVersion: 0, data: { kind: 'legacy' } });
    const fixture = dependencies();

    await routeWorkshopRegistryMetadataQueueBatch(
      batch(message),
      { DAOYUAN_ENVIRONMENT: 'preview' },
      fixture.values,
    );

    expect(message.retry).toHaveBeenCalledExactlyOnceWith({ delaySeconds: 60 });
    expect(message.ack).not.toHaveBeenCalled();
    expect(mocks.report).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        operation: 'consume_registry_metadata_decode',
      }),
    );
  });
});
