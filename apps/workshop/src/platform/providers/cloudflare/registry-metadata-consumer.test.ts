import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  report: vi.fn(),
}));

vi.mock('@/platform/observability/server/reporter', () => ({
  reportWorkshopFailure: mocks.report,
}));

import { registryMetadataQueueMessageCodec } from '@/modules/registry/domain';
import type {
  RegistryMaintenanceExecutionV1,
} from '@/modules/registry/server/publication/maintenance';
import type {
  RegistryMetadataQueueDrainResult,
} from '@/modules/registry/server/publication/metadata-queue';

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
const previewQueue = 'daoyuan-workshop-preview-registry-metadata';

function queueMessage(body: unknown): WorkshopCloudflareQueueMessage & {
  ack: ReturnType<typeof vi.fn<() => void>>;
  retry: ReturnType<typeof vi.fn<(
    options?: Readonly<{ delaySeconds?: number }>,
  ) => void>>;
} {
  return {
    body,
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
  const drainer = {
    drainNextMetadataRequest: vi.fn<
      () => Promise<RegistryMetadataQueueDrainResult>
    >(async () => ({ status: 'empty' })),
  };
  const maintenance = {
    runCardManifestReconciliation: vi.fn<
      () => Promise<RegistryMaintenanceExecutionV1>
    >(async () => ({
      initialDrain: { succeededCount: 0, recoveredCount: 0, hasMore: false },
      action: { kind: 'none' as const, reason: 'current' as const },
    })),
    runScheduledMaintenance: vi.fn<
      () => Promise<RegistryMaintenanceExecutionV1>
    >(async () => ({
      initialDrain: { succeededCount: 0, recoveredCount: 0, hasMore: false },
      action: { kind: 'none' as const, reason: 'descriptor_fresh' as const },
    })),
  };
  return {
    drainer,
    maintenance,
    values: {
      getDrainer: vi.fn(() => drainer),
      getMaintenanceService: vi.fn(() => maintenance),
      refreshConsumerPages: vi.fn(async () => undefined),
      sendQueueMessage: vi.fn(async () => undefined),
      now: () => Date.parse('2026-08-27T00:00:00.000Z'),
    },
  };
}

describe('Workshop Registry metadata Queue consumer', () => {
  beforeEach(() => {
    mocks.report.mockReset();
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
    expect(fixture.values.sendQueueMessage).toHaveBeenCalledExactlyOnceWith({
      kind: 'continuation',
    });
    expect(message.ack).toHaveBeenCalledOnce();
    expect(message.retry).not.toHaveBeenCalled();
  });

  it('refreshes Consumer Pages again before acknowledging a redelivered request', async () => {
    const body = registryMetadataQueueMessageCodec.encode({
      kind: 'request_committed',
      requestId,
    });
    const firstDelivery = queueMessage(body);
    const redelivery = queueMessage(body);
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
        requestId,
        kind: 'package_withdrawn',
        generation: '2',
        changed: true,
        recovery: 'committed',
        hasMore: false,
      })
      .mockResolvedValueOnce({ status: 'empty' });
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
        requestId,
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

  it('acknowledges a terminal ledger failure after reporting its lineage', async () => {
    const message = queueMessage(registryMetadataQueueMessageCodec.encode({
      kind: 'request_committed',
      requestId,
    }));
    const fixture = dependencies();
    fixture.drainer.drainNextMetadataRequest.mockResolvedValue({
      status: 'failed',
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
      expect.any(Error),
      expect.objectContaining({
        operation: 'consume_registry_metadata_terminal_failure',
        requestId,
        retryable: false,
      }),
    );
  });

  it('runs CardManifest drift only for its reconciliation message', async () => {
    const message = queueMessage(registryMetadataQueueMessageCodec.encode({
      kind: 'card_manifest_reconciliation',
    }));
    const fixture = dependencies();
    fixture.maintenance.runCardManifestReconciliation.mockResolvedValue({
      initialDrain: { succeededCount: 0, recoveredCount: 0, hasMore: false },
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
    const redelivery = queueMessage(body);
    const fixture = dependencies();
    fixture.maintenance.runCardManifestReconciliation
      .mockResolvedValueOnce({
        initialDrain: { succeededCount: 0, recoveredCount: 0, hasMore: false },
        action: {
          kind: 'card_manifests_changed',
          requestId,
          generation: '2',
          recovery: 'committed',
        },
      })
      .mockResolvedValueOnce({
        initialDrain: { succeededCount: 0, recoveredCount: 0, hasMore: false },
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
      initialDrain: { succeededCount: 4, recoveredCount: 1, hasMore: true },
      action: { kind: 'none', reason: 'backlog_remaining' },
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
