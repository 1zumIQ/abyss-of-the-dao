import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import createResponseStoreCdnCacheAdapter from '@vinext/cloudflare/cache/response-store-cdn.runtime';
import { encodeCloudflareCacheTag } from '@vinext/cloudflare/cache/cdn-adapter.runtime';
import { installResponseStorePurge } from '../../tooling/testing/response-store';
import { getCdnCacheAdapter, setCdnCacheAdapter } from 'vinext/shims/cdn-cache';
import { buildAppPageTags } from '../../node_modules/vinext/dist/server/implicit-tags.js';
import { runCdnRoute } from '../../tooling/testing/vinext-cdn-admission';

const mocks = vi.hoisted(() => ({
  recoverWorkflows: vi.fn(async () => undefined),
  scheduledMaintenance: vi.fn(async () => undefined),
  drainRegistryMetadata: vi.fn(async () => ({ status: 'empty' as const })),
  maintainRegistry: async () => ({
    initialDrain: {
      succeededCount: 0, recoveredCount: 0, hasMore: false, hasContentChanges: false,
    },
    action: { kind: 'none', reason: 'descriptor_fresh' },
  }),
}));

vi.mock('@/platform/providers/cloudflare/workflow-recovery', () => ({
  recoverWorkshopExpiredWorkflows: mocks.recoverWorkflows,
}));
vi.mock('@/app/workshop/api/internal/maintenance/_lib/scheduled-maintenance', () => ({
  runWorkshopScheduledMaintenance: mocks.scheduledMaintenance,
}));

vi.mock('@/modules/publication/server/registry-publication-runtime', () => ({
  getWorkshopPublicationRegistryRuntime: () => ({
    metadataQueueDrainer: { drainNextMetadataRequest: mocks.drainRegistryMetadata },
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
vi.mock('next/cache', () => import('vinext/shims/cache'));
vi.mock('#workshop/provider/cache-invalidation', () => vi.importActual<Record<string, unknown>>(
  pathToFileURL(resolve(process.cwd(), 'src/platform/providers/cloudflare/cache-invalidation.ts')).href,
));
vi.mock('#workshop/provider/cache-headers', () => vi.importActual<Record<string, unknown>>(
  pathToFileURL(resolve(process.cwd(), 'src/platform/providers/cloudflare/cache-headers.ts')).href,
));
vi.mock('#workshop/provider/runtime-environment', () => vi.importActual<Record<string, unknown>>(
  pathToFileURL(resolve(process.cwd(), 'src/platform/providers/cloudflare/runtime-environment.ts')).href,
));

import worker, {
  WorkshopReleasePublicationWorkflow,
  WorkshopValidationWorkflow,
} from '@/app/cloudflare-worker';
import { registryMetadataQueueMessageCodec } from '@/modules/registry/domain';
import { revalidateWorkshopConsumerCache } from '@/modules/registry/server/consumer-cache';
import { createWorkshopAccessProxy } from '@/modules/access/server';
import { publicRegistryReadHeaders } from '@/modules/registry/server/public-cache-policy';
import { createWorkshopConsumerCacheRefreshHandler } from '@/app/workshop/api/internal/maintenance/consumer-cache/_lib/handler';
import { WorkshopReleasePublicationWorkflow as PublicationWorkflowClass } from '@/platform/providers/cloudflare/workflows/publication';
import { WorkshopValidationWorkflow as ValidationWorkflowClass } from '@/platform/providers/cloudflare/workflows/validation';
import { installVinextFetchHandlerStub, resetVinextFetchHandlerStub } from '../../tooling/testing/vinext-fetch-handler-stub';

const { config } = await vi.importActual<{ config: { matcher: readonly string[] } }>(
  pathToFileURL(resolve(process.cwd(), 'src/proxy.ts')).href,
);

let previousAdapter: ReturnType<typeof getCdnCacheAdapter>;
beforeEach(() => {
  previousAdapter = getCdnCacheAdapter();
  setCdnCacheAdapter(createResponseStoreCdnCacheAdapter({}));
  vi.stubEnv('DAOYUAN_ENVIRONMENT', 'preview');
  vi.stubEnv('VERCEL_ENV', 'preview');
});
afterEach(() => {
  resetVinextFetchHandlerStub();
  setCdnCacheAdapter(previousAdapter);
  vi.unstubAllEnvs();
});

function cacheRefreshFixture() {
  const environment = {
    DAOYUAN_ENVIRONMENT: 'preview',
    DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
    DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET:
      'cHJldmlldy13b3JrZXItbG9vcGJhY2stc2VjcmV0',
  };
  const workerEnv = environment as unknown as CloudflareEnv;
  // Cache external responses by their actual framework/application tags.
  const cachedResponses = new Map([
    ...['en', 'zh'].map(locale => [
      `/workshop/${locale}`,
      new Response(`${locale} directory`, { headers: {
        'Cache-Tag': buildAppPageTags(
          `/workshop/${locale}`, [], ['workshop', '[locale]', '(site)', '(consumer)'],
        ).map(encodeCloudflareCacheTag).join(','),
      } }),
    ] as const),
    ['/workshop/api/registry/packages', new Response('packages', {
      headers: publicRegistryReadHeaders(environment),
    })],
    ['/unrelated', new Response('unrelated', { headers: { 'Cache-Tag': encodeCloudflareCacheTag('other-content') } })],
  ]);
  const ack = vi.fn();
  const retry = vi.fn();
  const responses: Response[] = [];
  const failures: unknown[] = [];
  const receiverContext = {
    waitUntil(promise: Promise<unknown>) { void promise.catch(() => undefined); },
  };
  installResponseStorePurge(async ({ tags = [] }) => {
      for (const [url, response] of cachedResponses) {
        const responseTags = response.headers.get('cache-tag')?.split(',') ?? [];
        if (tags.some(tag => responseTags.includes(tag))) cachedResponses.delete(url);
      }
      return { backingStoreUpdated: true, edgePurgeAccepted: true };
  });
  const maintenance = createWorkshopConsumerCacheRefreshHandler({
    environment,
    refreshConsumerPages: revalidateWorkshopConsumerCache,
  });
  installVinextFetchHandlerStub(async (request, _environment, context) => {
    expect(ack).not.toHaveBeenCalled();
    const response = await runCdnRoute(request, {
      middleware: {
        config,
        proxy: createWorkshopAccessProxy({
          environment,
          readAccess: async () => ({ kind: 'unauthenticated' }),
        }),
      },
      handler: maintenance,
      dynamic: 'force-dynamic',
      context: context as typeof receiverContext,
    }).catch((error: unknown) => { failures.push(error); throw error; });
    responses.push(response);
    return response;
  });
  const dispatch = vi.fn(async (request: Request) => {
    if (worker.fetch === undefined) throw new Error('Worker fetch unavailable');
    return worker.fetch(
      request as Parameters<NonNullable<typeof worker.fetch>>[0],
      workerEnv,
      receiverContext as unknown as ExecutionContext,
    );
  });
  const context = {
    passThroughOnException() {},
    waitUntil(promise: Promise<unknown>) { void promise.catch(() => undefined); },
    // Reproduces the observed event capability failure, not a claim that all
    // Cloudflare Queue contexts reject purge. The receiving fetch can purge.
    cache: { purge: async () => { throw new Error('Event cache unavailable'); } },
    exports: { default: { fetch: dispatch } },
  } as unknown as ExecutionContext;
  async function deliver(
    kind: 'continuation' | 'card_manifest_reconciliation' | 'scheduled_reconciliation',
    attempts = 1,
  ) {
    if (worker.queue === undefined) throw new Error('Worker Queue unavailable');
    await worker.queue({
      queue: 'daoyuan-workshop-preview-registry-metadata',
      messages: [{
        id: 'registry-metadata-message', timestamp: new Date('2026-09-08T00:00:00Z'), attempts,
        body: registryMetadataQueueMessageCodec.encode({ kind }), ack, retry,
      }],
      ackAll: vi.fn(), retryAll: vi.fn(),
    } as unknown as MessageBatch, workerEnv, context);
  }
  return { cachedResponses, responses, failures, ack, retry, dispatch, deliver };
}

it('re-exports both Workflow entrypoint classes and worker handlers', () => {
  expect(WorkshopReleasePublicationWorkflow).toBe(PublicationWorkflowClass);
  expect(WorkshopValidationWorkflow).toBe(ValidationWorkflowClass);
  expect(typeof worker.fetch).toBe('function');
  expect(typeof worker.scheduled).toBe('function');
  expect(typeof worker.queue).toBe('function');
});

it('routes ten-minute recovery separately from two-hour maintenance', async () => {
  if (worker.scheduled === undefined) throw new Error('Worker schedule unavailable');
  const environment = {
    DAOYUAN_ENVIRONMENT: 'preview',
    DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  } as CloudflareEnv;
  const context = {
    waitUntil(_promise: Promise<unknown>) {},
  } as ExecutionContext;
  await worker.scheduled({
    cron: '*/10 * * * *',
    scheduledTime: Date.parse('2026-09-25T03:40:00Z'),
  } as ScheduledController, environment, context);
  expect(mocks.recoverWorkflows).toHaveBeenCalledWith(environment);
  expect(mocks.scheduledMaintenance).not.toHaveBeenCalled();

  await worker.scheduled({
    cron: '10 */2 * * *',
    scheduledTime: Date.parse('2026-09-25T04:10:00Z'),
  } as ScheduledController, environment, context);
  expect(mocks.scheduledMaintenance).toHaveBeenCalledOnce();
});

it.each([
  { kind: 'continuation', attempts: 1, refresh: true },
  { kind: 'card_manifest_reconciliation', attempts: 1, refresh: true },
  { kind: 'scheduled_reconciliation', attempts: 1, refresh: false },
  { kind: 'scheduled_reconciliation', attempts: 2, refresh: true },
] as const)('refreshes receiving-scope page and API responses before ack: $kind attempt $attempts', async ({
  kind, attempts, refresh,
}) => {
  const fixture = cacheRefreshFixture();
  await fixture.deliver(kind, attempts);
  expect(fixture.failures).toEqual([]);
  expect(fixture.cachedResponses.has('/workshop/en')).toBe(!refresh);
  expect(fixture.cachedResponses.has('/workshop/zh')).toBe(!refresh);
  expect(fixture.cachedResponses.has('/workshop/api/registry/packages')).toBe(!refresh);
  expect(fixture.cachedResponses.has('/unrelated')).toBe(true);
  if (refresh) {
    expect(fixture.responses.at(-1)?.status).toBe(204);
    expect(fixture.responses.at(-1)?.headers.get('cache-control')).toContain('no-store');
  }
  expect(fixture.ack).toHaveBeenCalledOnce();
  expect(fixture.retry).not.toHaveBeenCalled();
});

it.each(['rejected-response', 'transport-failure'] as const)(
  'retains cached responses on %s and refreshes them on redelivery',
  async (failure) => {
    const fixture = cacheRefreshFixture();
    if (failure === 'transport-failure') {
      fixture.dispatch.mockRejectedValueOnce(new Error('Loopback unavailable'));
    } else {
      fixture.dispatch.mockResolvedValueOnce(new Response(null, { status: 500 }));
    }
    await fixture.deliver('card_manifest_reconciliation');
    expect(fixture.cachedResponses.has('/workshop/en')).toBe(true);
    expect(fixture.cachedResponses.has('/workshop/zh')).toBe(true);
    expect(fixture.cachedResponses.has('/workshop/api/registry/packages')).toBe(true);
    expect(fixture.ack).not.toHaveBeenCalled();
    expect(fixture.retry).toHaveBeenCalledOnce();

    await fixture.deliver('card_manifest_reconciliation', 2);
    expect([...fixture.cachedResponses.keys()]).toEqual(['/unrelated']);
    expect(fixture.responses.at(-1)?.status).toBe(204);
    expect(fixture.responses.at(-1)?.headers.get('cache-control')).toContain('no-store');
    expect(fixture.ack).toHaveBeenCalledOnce();
    expect(fixture.retry).toHaveBeenCalledOnce();
  },
);
