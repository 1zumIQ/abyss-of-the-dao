import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:workers';
import createResponseStoreCdnCacheAdapter from '@vinext/cloudflare/cache/response-store-cdn.runtime';
import { encodeCloudflareCacheTag } from '@vinext/cloudflare/cache/cdn-adapter.runtime';
import { installResponseStorePurge } from '../../tooling/testing/response-store';
import { getCdnCacheAdapter, setCdnCacheAdapter } from 'vinext/shims/cdn-cache';
import { buildAppPageTags } from '../../node_modules/vinext/dist/server/implicit-tags.js';
import { runCdnRoute } from '../../tooling/testing/vinext-cdn-admission';

const mocks = vi.hoisted(() => ({
  recoverWorkflows: vi.fn<typeof import('@/platform/providers/cloudflare/workflow-reconciliation')['reconcileWorkshopWorkflows']>(async () => undefined),
  scheduledMaintenance: vi.fn(async () => undefined),
  maintainRegistry: async () => ({
    action: { kind: 'none', reason: 'descriptor_fresh' },
  }),
}));

vi.mock('@/platform/providers/cloudflare/workflow-reconciliation', () => ({
  reconcileWorkshopWorkflows: mocks.recoverWorkflows,
}));
vi.mock('@/app/workshop/api/internal/maintenance/_lib/scheduled-maintenance', () => ({
  runWorkshopScheduledMaintenance: mocks.scheduledMaintenance,
}));

vi.mock('@/platform/publication/registry-publication-runtime', () => ({
  getWorkshopPublicationRegistryRuntime: () => ({
    queueWriter: {
      recoverReadySnapshot: async () => ({ status: 'unchanged' }),
      readPendingRequestIds: async () => [],
    },
    maintenanceService: {
      runScheduledMaintenance: mocks.maintainRegistry,
      runCardManifestReconciliation: mocks.maintainRegistry,
    },
  }),
}));
vi.mock('@daoyuan/workshop-observability/server/reporter', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/workshop-observability/server/reporter')>(),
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
vi.mock('#workshop/provider/production-access', () => vi.importActual<Record<string, unknown>>(
  pathToFileURL(resolve(process.cwd(), 'src/platform/providers/cloudflare/production-access.ts')).href,
));

import * as workerModule from '@/app/cloudflare-worker';
import { createWorkshopScheduledPass } from '@/app/workshop/api/internal/maintenance/_lib/scheduled-pass';
import { makeTestRunner } from '@daoyuan/effect-kit/testing';
import { readObservedEntry } from '@daoyuan/monitoring/entry';
import { readFailureIdHeader } from '@daoyuan/monitoring/failure-reference';
import { createSanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { WORKSHOP_DATABASE_COLUMNS_PATH } from '@daoyuan/content/workshop-identity';
import { registryMetadataQueueMessageCodec } from '@daoyuan/registry/domain/metadata-queue-message';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import { revalidateWorkshopConsumerCache } from '@/platform/registry/consumer-cache';
import { createWorkshopAccessPolicy } from '@daoyuan/workshop-governance/access/server';
import { createWorkshopAccessProxy } from '@/platform/access/proxy';
import { workshopAccessFlagProvider } from '#workshop/provider/production-access';
import { publicRegistryReadHeaders } from '@/platform/registry/public-cache-policy';
import { createWorkshopConsumerCacheRefreshHandler } from '@/app/workshop/api/internal/maintenance/consumer-cache/_lib/handler';
import { installVinextFetchHandlerStub, resetVinextFetchHandlerStub } from '../../tooling/testing/vinext-fetch-handler-stub';

const worker = workerModule.default;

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
          `/workshop/${locale}`, [], ['workshop', '[locale]', '(site)', '(consumer)', '(registry)'],
        ).map(encodeCloudflareCacheTag).join(','),
      } }),
    ] as const),
    ['/workshop/api/registry/packages', new Response('packages', {
      headers: publicRegistryReadHeaders(environment, [{ kind: 'directory' }]),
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
    refreshConsumerPages: () => revalidateWorkshopConsumerCache(),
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
    kind: 'card_manifest_reconciliation' | 'scheduled_reconciliation',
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

it('exports every entry through the wrapper of its kind, which applies Sentry', () => {
  const entries = Object.fromEntries(Object.entries(workerModule).map(([name, value]) => {
    const observed = readObservedEntry(value);
    return [name, observed?.sentry === true ? observed.kind : 'unwrapped'];
  }));

  // A new export fails here until it goes through `observed-entry.ts`.
  expect(entries).toEqual({
    default: 'worker',
    ResponseStoreRetentionWorkflow: 'workflow',
    WorkshopReleasePublicationWorkflow: 'workflow',
    WorkshopPublicationStepEntrypoint: 'entrypoint',
    WorkshopValidationWorkflow: 'workflow',
    WorkshopScriptReviewOutbound: 'entrypoint',
    WorkshopScriptReviewSandbox: 'durable_object',
    WorkshopScriptReviewSettings: 'durable_object',
    WorkshopScriptReviewWorkflow: 'workflow',
    WikiPublicationWorkflow: 'workflow',
    WorkshopWikiAgentSettings: 'durable_object',
    WorkshopWikiGenerationWorkflow: 'workflow',
    WorkshopScriptReviewAgent: 'agent',
    WorkshopWikiSummaryAgent: 'agent',
  });
});

it('checks the zone and artifact binding before entering the framework', async () => {
  if (worker.fetch === undefined) throw new Error('Worker fetch unavailable');
  installVinextFetchHandlerStub(() => new Response(null, { status: 204 }));
  const context = {
    waitUntil(promise: Promise<unknown>) { void promise.catch(() => undefined); },
  } as ExecutionContext;
  const path = '/workshop/api/registry/packages/mod%3Aexample/releases/1.0.0/artifact';
  const limit = vi.fn<RateLimit['limit']>().mockResolvedValue({ success: false });
  function dispatch(
    method: string,
    pathname: string,
    bindings: { enabled?: string; limiter?: RateLimit } = { enabled: 'true', limiter: { limit } },
  ) {
    return worker.fetch!(
      new Request(`https://daoyuan.example${pathname}`, {
        method,
        headers: { 'CF-Connecting-IP': '192.0.2.42', 'X-Forwarded-For': '192.0.2.43' },
      }) as Parameters<NonNullable<typeof worker.fetch>>[0],
      {
        ...env,
        DAOYUAN_WORKSHOP_ZONE_ENABLED: bindings.enabled,
        ARTIFACT_RATE_LIMITER: bindings.limiter,
      } as CloudflareEnv,
      context,
    );
  }

  const disabled = await dispatch('GET', path, { enabled: 'TRUE', limiter: { limit } });
  expect(disabled.status).toBe(404);
  expect(limit).not.toHaveBeenCalled();

  for (const [method, pathname] of [
    ['GET', '/workshop/api/registry/downloads/counts'],
    ['GET', path.replace('/artifact', '/readme')],
    ['GET', path.replace('mod%3Aexample', 'extra/mod%3Aexample')],
    ['POST', path],
    ['GET', '/workshop/api/internal/maintenance/consumer-cache'],
  ] as const) expect((await dispatch(method, pathname)).status).toBe(204);
  expect(limit).not.toHaveBeenCalled();

  const denied = await dispatch('GET', `${path}/`);
  expect(limit).toHaveBeenCalledExactlyOnceWith({ key: '192.0.2.42' });
  expect(denied.status).toBe(429);
  expect(denied.headers.get('retry-after')).toBe('10');
  expect(denied.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
  expect(await denied.json()).toMatchObject({ schemaVersion: 1, data: { code: 'RATE_LIMITED' } });
  expect((await dispatch('GET', WORKSHOP_DATABASE_COLUMNS_PATH)).status).toBe(429);
  const head = await dispatch('HEAD', path);
  expect(head.status).toBe(429);
  expect(await head.text()).toBe('');

  limit.mockRejectedValueOnce(new Error('binding unavailable'));
  const unavailable = await dispatch('GET', path);
  expect(unavailable.status).toBe(503);
  expect(unavailable.headers.get('retry-after')).toBe('5');
  expect(await unavailable.json()).toMatchObject({ data: { code: 'SERVICE_UNAVAILABLE' } });
  const missing = await dispatch('HEAD', path, { enabled: 'true' });
  expect(missing.status).toBe(503);
  expect(await missing.text()).toBe('');

  limit.mockResolvedValueOnce({ success: true });
  expect((await dispatch('GET', path)).status).toBe(204);
});

it('uses Cloudflare environment and Flagship admission before database-consuming HTTP handlers', async () => {
  const previousFlags = env.WORKSHOP_ACCESS_FLAGS;
  const getBooleanDetails = vi.fn().mockResolvedValue({ value: false });
  Object.assign(env, { WORKSHOP_ACCESS_FLAGS: { getBooleanDetails } });
  try {
    const environment = {
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true', DAOYUAN_ENVIRONMENT: 'production', VERCEL_ENV: 'preview',
    };
    const handler = vi.fn(async () => new Response(null, {
      status: 401, headers: { 'WWW-Authenticate': 'DPoP' },
    }));
    const proxy = createWorkshopAccessProxy({
      environment,
      readAccess: createWorkshopAccessPolicy({
        readSession: async () => null,
        accessProvider: workshopAccessFlagProvider,
      }),
    });
    const dispatch = (pathname: string) => runCdnRoute(new Request(`https://daoyuan.example${pathname}`), {
      middleware: { config, proxy }, handler, dynamic: 'force-dynamic',
    });
    const artifact = '/workshop/api/registry/packages/mod%3Aexample/releases/1.0.0/artifact';
    const readiness = '/workshop/api/readyz/authoring';
    expect((await dispatch(artifact)).status).toBe(403);
    getBooleanDetails.mockResolvedValue({ value: false, errorCode: 'FLAG_NOT_FOUND' });
    const reported: SanitizedWorkshopFailure[] = [];
    const { installWorkshopFailureReporter } = await vi.importActual<
      typeof import('@daoyuan/workshop-observability/server/reporter')
    >('@daoyuan/workshop-observability/server/reporter');
    installWorkshopFailureReporter((error, context) => {
      const failure = createSanitizedWorkshopFailure(error, 'cloudflare-worker', context);
      if (failure !== null) reported.push(failure);
      return failure;
    });
    const unavailable = await dispatch(readiness);
    // The 503 carries the ID of the record the access policy wrote.
    expect(reported).toMatchObject([{ operation: 'check_workshop_access' }]);
    expect(readFailureIdHeader(unavailable.headers)).toBe(reported[0]?.failureId);
    expect(unavailable.status).toBe(503);
    expect(unavailable.headers.get('retry-after')).toBe('60');
    expect(handler).not.toHaveBeenCalled();

    getBooleanDetails.mockResolvedValue({ value: true });
    const admitted = await dispatch(artifact);
    expect(admitted.status).toBe(401);
    expect(admitted.headers.get('www-authenticate')).toBe('DPoP');
    expect(handler).toHaveBeenCalledOnce();

    environment.DAOYUAN_ENVIRONMENT = 'preview';
    environment.VERCEL_ENV = 'production';
    getBooleanDetails.mockResolvedValue({ value: false }).mockClear();
    for (const pathname of [artifact, readiness]) expect((await dispatch(pathname)).status).toBe(401);
    expect(getBooleanDetails).not.toHaveBeenCalled();
  } finally {
    Object.assign(env, { WORKSHOP_ACCESS_FLAGS: previousFlags });
  }
});

it.each([
  ['preview', '10,40 * * * *'],
  ['production', '*/10 * * * *'],
] as const)('routes %s recovery separately from two-hour maintenance', async (target, cron) => {
  if (worker.scheduled === undefined) throw new Error('Worker schedule unavailable');
  const environment = {
    DAOYUAN_ENVIRONMENT: target,
    DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  } as CloudflareEnv;
  const context = {
    waitUntil(_promise: Promise<unknown>) {},
  } as ExecutionContext;
  await worker.scheduled({
    cron,
    scheduledTime: Date.parse('2026-09-25T03:40:00Z'),
  } as ScheduledController, environment, context);
  expect(mocks.recoverWorkflows).toHaveBeenCalledWith(environment, expect.objectContaining({ aborted: false }));
  expect(mocks.scheduledMaintenance).not.toHaveBeenCalled();

  await worker.scheduled({
    cron: '10 */2 * * *',
    scheduledTime: Date.parse('2026-09-25T04:10:00Z'),
  } as ScheduledController, environment, context);
  expect(mocks.scheduledMaintenance).toHaveBeenCalledOnce();
  expect(mocks.recoverWorkflows).toHaveBeenCalledOnce();
});

it('rejects the ten-minute trigger in Preview without querying the database', async () => {
  await expect(createWorkshopScheduledPass()({
    cron: '*/10 * * * *',
    scheduledTime: Date.parse('2026-09-25T03:20:00Z'),
  } as ScheduledController, { DAOYUAN_ENVIRONMENT: 'preview' } as CloudflareEnv))
    .rejects.toMatchObject({ reason: 'cron_not_configured' });
  expect(mocks.recoverWorkflows).not.toHaveBeenCalled();
  expect(mocks.scheduledMaintenance).not.toHaveBeenCalled();
});

it.each([
  { outlasted: false, runs: 2, warnings: [] },
  { outlasted: true, runs: 0, warnings: [2] },
])('starts the scheduled Wiki runs only within the two-hour pass budget (outlasted: $outlasted)', async ({
  outlasted, runs, warnings,
}) => {
  const test = makeTestRunner();
  try {
    mocks.scheduledMaintenance.mockImplementationOnce(async () => {
      // The maintenance step outlasts the pass budget on the virtual clock.
      if (outlasted) await test.advance(await test.nextWakeUp());
      return undefined;
    });
    const report = vi.mocked(reportWorkshopFailure);
    report.mockClear();
    const create = vi.fn(async () => ({}));

    await createWorkshopScheduledPass({ runner: test.runner })({
      cron: '10 */2 * * *',
      scheduledTime: Date.parse('2026-09-25T04:10:00Z'),
    } as ScheduledController, {
      DAOYUAN_ENVIRONMENT: 'preview',
      WIKI_DATASETS: {},
      WIKI_CATALOG_POINTER: {},
      WIKI_PUBLICATION_WORKFLOW: { create },
    } as unknown as CloudflareEnv);

    expect(create).toHaveBeenCalledTimes(runs);
    expect(report.mock.calls.map(([, context]) => context.errorProjection?.counters?.pendingItems)).toEqual(warnings);
  } finally {
    await test.dispose();
  }
});

it.each([
  { kind: 'card_manifest_reconciliation', attempts: 1, refresh: true },
  { kind: 'scheduled_reconciliation', attempts: 1, refresh: false },
  { kind: 'scheduled_reconciliation', attempts: 2, refresh: false },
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
