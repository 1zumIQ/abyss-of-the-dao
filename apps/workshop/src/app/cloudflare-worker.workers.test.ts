import { afterEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  drainRegistryMetadata: vi.fn(async () => ({ status: 'empty' as const })),
}));

vi.mock('@/modules/publication/server/registry-publication-runtime', () => ({
  getWorkshopPublicationRegistryRuntime: () => ({
    metadataQueueDrainer: {
      drainNextMetadataRequest: mocks.drainRegistryMetadata,
    },
    maintenanceService: {
      runScheduledMaintenance: async () => ({
        initialDrain: {
          succeededCount: 0, recoveredCount: 0, hasMore: false, hasContentChanges: false,
        },
        action: { kind: 'none', reason: 'descriptor_fresh' },
      }),
    },
  }),
}));

import worker, {
  WorkshopReleasePublicationWorkflow,
  WorkshopValidationWorkflow,
} from '@/app/cloudflare-worker';
import {
  registryMetadataQueueMessageCodec,
} from '@/modules/registry/domain';
import {
  WorkshopReleasePublicationWorkflow as PublicationWorkflowClass,
} from '@/platform/providers/cloudflare/workflows/publication';
import {
  WorkshopValidationWorkflow as ValidationWorkflowClass,
} from '@/platform/providers/cloudflare/workflows/validation';
import {
  installVinextFetchHandlerStub,
  resetVinextFetchHandlerStub,
} from '../../tooling/testing/vinext-fetch-handler-stub';

afterEach(() => resetVinextFetchHandlerStub());

it('re-exports both Workflow entrypoint classes and worker handlers', () => {
  expect(WorkshopReleasePublicationWorkflow).toBe(PublicationWorkflowClass);
  expect(WorkshopValidationWorkflow).toBe(ValidationWorkflowClass);
  expect(typeof worker.fetch).toBe('function');
  expect(typeof worker.scheduled).toBe('function');
  expect(typeof worker.queue).toBe('function');
});

it.each([
  { kind: 'continuation', attempts: 1, refresh: true },
  { kind: 'scheduled_reconciliation', attempts: 1, refresh: false },
  { kind: 'scheduled_reconciliation', attempts: 2, refresh: true },
] as const)('dispatches required consumer refresh before ack: $kind attempt $attempts', async ({
  kind, attempts, refresh,
}) => {
  const ack = vi.fn();
  const retry = vi.fn();
  const directFetch = vi.fn(async (
    request: Request,
    _environment: unknown,
    _context: unknown,
  ) => {
    expect(ack).not.toHaveBeenCalled();
    expect(request.method).toBe('GET');
    expect(new URL(request.url).pathname).toBe(
      '/workshop/api/internal/maintenance/consumer-cache',
    );
    expect(request.headers.get('authorization')).toBe(
      'Bearer cHJldmlldy13b3JrZXItbG9vcGJhY2stc2VjcmV0',
    );
    expect(request.redirect).toBe('manual');
    return new Response(null, { status: 204 });
  });
  installVinextFetchHandlerStub(directFetch);
  const loopbackFetch = vi.fn(async () => (
    new Response(null, { status: 204 })
  ));
  const context = {
    passThroughOnException() {},
    waitUntil(promise: Promise<unknown>) {
      void promise.catch(() => undefined);
    },
    exports: { default: { fetch: loopbackFetch } },
  } as unknown as ExecutionContext;
  const workerEnv = {
    DAOYUAN_ENVIRONMENT: 'preview',
    DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
    DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET:
      'cHJldmlldy13b3JrZXItbG9vcGJhY2stc2VjcmV0',
  } as unknown as CloudflareEnv;
  const batch = {
    queue: 'daoyuan-workshop-preview-registry-metadata',
    messages: [{
      id: 'registry-metadata-message',
      timestamp: new Date('2026-08-27T00:00:00.000Z'),
      attempts,
      body: registryMetadataQueueMessageCodec.encode({
        kind,
      }),
      ack,
      retry,
    }],
    ackAll: vi.fn(),
    retryAll: vi.fn(),
  } as unknown as MessageBatch;

  if (worker.queue === undefined) {
    throw new Error('Workshop Queue handler is unavailable');
  }
  await worker.queue(batch, workerEnv, context);

  expect(directFetch).toHaveBeenCalledTimes(refresh ? 1 : 0);
  expect(loopbackFetch).not.toHaveBeenCalled();
  expect(ack).toHaveBeenCalledOnce();
  expect(retry).not.toHaveBeenCalled();
});
