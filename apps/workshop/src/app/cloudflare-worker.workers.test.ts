import { afterEach, expect, it, vi } from 'vitest';
import { CloudflareCdnCacheAdapter } from '@vinext/cloudflare/cache/cdn-adapter.runtime';
import { runWithExecutionContext } from 'vinext/shims/request-context';

const mocks = vi.hoisted(() => ({
  drainRegistryMetadata: vi.fn(async () => ({ status: 'empty' as const })),
  maintainRegistry: async () => ({
    initialDrain: {
      succeededCount: 0, recoveredCount: 0, hasMore: false, hasContentChanges: false,
    },
    action: { kind: 'none', reason: 'descriptor_fresh' },
  }),
}));

vi.mock('@/modules/publication/server/registry-publication-runtime', () => ({
  getWorkshopPublicationRegistryRuntime: () => ({
    metadataQueueDrainer: {
      drainNextMetadataRequest: mocks.drainRegistryMetadata,
    },
    maintenanceService: {
      runScheduledMaintenance: mocks.maintainRegistry,
      runCardManifestReconciliation: mocks.maintainRegistry,
    },
  }),
}));

vi.mock('@/platform/observability/server/reporter', () => ({
  installWorkshopFailureReporter: vi.fn(),
  reportWorkshopFailure: vi.fn(),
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
  { kind: 'card_manifest_reconciliation', attempts: 1, refresh: true },
  { kind: 'scheduled_reconciliation', attempts: 1, refresh: false },
  { kind: 'scheduled_reconciliation', attempts: 2, refresh: true },
] as const)('refreshes through the receiving fetch capability before ack: $kind attempt $attempts', async ({
  kind, attempts, refresh,
}) => {
  const ack = vi.fn();
  const retry = vi.fn();
  const cachedResponses = new Set(['/workshop']);
  const receiverContext = {
    waitUntil(promise: Promise<unknown>) {
      void promise.catch(() => undefined);
    },
    cache: {
      purge: async () => {
        cachedResponses.clear();
        return { success: true, errors: [] };
      },
    },
  };
  installVinextFetchHandlerStub(async (
    request: Request,
    _environment: unknown,
    context: unknown,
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
    try {
      await runWithExecutionContext(
        context as typeof receiverContext,
        () => new CloudflareCdnCacheAdapter().revalidateTag('published-content'),
      );
    } catch {
      return new Response(null, { status: 500 });
    }
    return new Response(null, { status: 204 });
  });
  const context = {
    passThroughOnException() {},
    waitUntil(promise: Promise<unknown>) {
      void promise.catch(() => undefined);
    },
    // Models the observed event-context failure without asserting that all
    // Cloudflare Queue contexts reject purge. The receiving fetch can purge.
    cache: { purge: async () => { throw new Error('Event cache unavailable'); } },
    exports: { default: { fetch: async (request: Request) => {
      if (worker.fetch === undefined) throw new Error('Worker fetch unavailable');
      return worker.fetch(
        request as Parameters<NonNullable<typeof worker.fetch>>[0],
        workerEnv,
        receiverContext as unknown as ExecutionContext,
      );
    } } },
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

  expect(cachedResponses.has('/workshop')).toBe(!refresh);
  expect(ack).toHaveBeenCalledOnce();
  expect(retry).not.toHaveBeenCalled();
});

it.each(['rejected-response', 'transport-failure'] as const)(
  'retries instead of acknowledging a failed fetch invocation: %s',
  async (failure) => {
    const ack = vi.fn();
    const retry = vi.fn();
    const context = {
      passThroughOnException() {},
      waitUntil(promise: Promise<unknown>) { void promise.catch(() => undefined); },
      exports: { default: { fetch: async () => {
        if (failure === 'transport-failure') throw new Error('Loopback unavailable');
        return new Response(null, { status: 500 });
      } } },
    } as unknown as ExecutionContext;
    const batch = {
      queue: 'daoyuan-workshop-preview-registry-metadata',
      messages: [{
        id: 'registry-metadata-failure', timestamp: new Date(), attempts: 1,
        body: registryMetadataQueueMessageCodec.encode({ kind: 'card_manifest_reconciliation' }),
        ack, retry,
      }],
      ackAll: vi.fn(), retryAll: vi.fn(),
    } as unknown as MessageBatch;
    if (worker.queue === undefined) throw new Error('Worker Queue unavailable');
    await worker.queue(batch, {
      DAOYUAN_ENVIRONMENT: 'preview',
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
      DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET:
        'cHJldmlldy13b3JrZXItbG9vcGJhY2stc2VjcmV0',
    } as unknown as CloudflareEnv, context);
    expect(ack).not.toHaveBeenCalled();
    expect(retry).toHaveBeenCalledOnce();
  },
);
