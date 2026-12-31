import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure';
import type { WorkshopFailureReporter } from '@daoyuan/workshop-observability/failure/contract';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';
import { encodeRegistryConsumerCacheRefreshHeader, REGISTRY_CONSUMER_CACHE_REFRESH_HEADER } from '@daoyuan/registry/domain/consumer-cache-invalidation';

const routeMocks = vi.hoisted(() => ({
  getWorkshopPublicationRegistryRuntime: vi.fn(),
  resolveConsumerCacheInvalidation: vi.fn(),
  revalidateWorkshopConsumerCache: vi.fn(),
}));

vi.mock('@/platform/publication/registry-publication-runtime', () => ({
  getWorkshopPublicationRegistryRuntime: routeMocks.getWorkshopPublicationRegistryRuntime,
}));
vi.mock('@/platform/registry/consumer-cache', () => ({
  revalidateWorkshopConsumerCache: routeMocks.revalidateWorkshopConsumerCache,
}));

import * as consumerCacheRoute from '../route';
import { createWorkshopConsumerCacheRefreshHandler } from './handler';

const previewSecret =
  'cHJldmlldy1jb25zdW1lci1jYWNoZS1yZWZyZXNoLXNlY3JldA';
const endpoint =
  'https://workshop.internal/workshop/api/internal/maintenance/consumer-cache';

function previewEnvironment() {
  return {
    DAOYUAN_ENVIRONMENT: 'preview',
    DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
    DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: previewSecret,
  };
}

function request(options: Readonly<{
  method?: string;
  query?: string;
  secret?: string;
}> = {}) {
  return new Request(`${endpoint}${options.query ?? ''}`, {
    method: options.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${options.secret ?? previewSecret}`,
    },
  });
}

describe('Workshop consumer cache refresh handler', () => {
  beforeEach(() => {
    routeMocks.getWorkshopPublicationRegistryRuntime.mockReset();
    routeMocks.resolveConsumerCacheInvalidation.mockReset();
    routeMocks.revalidateWorkshopConsumerCache.mockReset();
    routeMocks.getWorkshopPublicationRegistryRuntime.mockReturnValue({
      cacheInvalidationService: {
        resolveConsumerCacheInvalidation: routeMocks.resolveConsumerCacheInvalidation,
      },
    });
    routeMocks.revalidateWorkshopConsumerCache.mockResolvedValue(undefined);
  });

  afterEach(() => {
    installWorkshopFailureReporter(() => undefined);
    vi.unstubAllEnvs();
  });

  it('exports only a dynamic Node GET entrypoint', () => {
    expect(consumerCacheRoute.runtime).toBe('nodejs');
    expect(consumerCacheRoute.dynamic).toBe('force-dynamic');
    expect(consumerCacheRoute.GET).toEqual(expect.any(Function));
  });

  it('revalidates only an authorized exact maintenance request', async () => {
    const refreshConsumerPages = vi.fn();
    const handler = createWorkshopConsumerCacheRefreshHandler({
      environment: previewEnvironment(),
      refreshConsumerPages,
    });

    const response = await handler(request());

    expect(response.status).toBe(204);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(refreshConsumerPages).toHaveBeenCalledOnce();
  });

  it.each([
    ['wrong secret', request({ secret: `${previewSecret}x` }), 401],
    ['query parameters', request({ query: '?unexpected=1' }), 400],
    ['wrong method', request({ method: 'POST' }), 400],
  ])('rejects %s without revalidating', async (_label, invalidRequest, status) => {
    const refreshConsumerPages = vi.fn();
    const handler = createWorkshopConsumerCacheRefreshHandler({
      environment: previewEnvironment(),
      refreshConsumerPages,
    });

    const response = await handler(invalidRequest);

    expect(response.status).toBe(status);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(refreshConsumerPages).not.toHaveBeenCalled();
  });

  it('fails closed before revalidation when the deployment is not configured', async () => {
    const refreshConsumerPages = vi.fn();
    const handler = createWorkshopConsumerCacheRefreshHandler({
      environment: {
        ...previewEnvironment(),
        DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: undefined,
      },
      refreshConsumerPages,
    });

    const response = await handler(request());

    expect(response.status).toBe(404);
    expect(refreshConsumerPages).not.toHaveBeenCalled();
  });

  it('passes the decoded durable target to the refresh owner', async () => {
    const target = { kind: 'requests' as const, requestIds: ['01a17966-175a-723b-a7a4-45951df351da'] };
    const incoming = request();
    incoming.headers.set(REGISTRY_CONSUMER_CACHE_REFRESH_HEADER, encodeRegistryConsumerCacheRefreshHeader(target));
    const refreshConsumerPages = vi.fn();
    const handler = createWorkshopConsumerCacheRefreshHandler({ environment: previewEnvironment(), refreshConsumerPages });
    expect((await handler(incoming)).status).toBe(204);
    expect(refreshConsumerPages).toHaveBeenCalledWith(target);
  });

  it('resolves a scoped target through the exported route before acknowledging refresh', async () => {
    vi.stubEnv('DAOYUAN_ENVIRONMENT', 'preview');
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');
    vi.stubEnv('DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET', previewSecret);
    const target = {
      kind: 'requests' as const,
      requestIds: ['01a17966-175a-723b-a7a4-45951df351da'],
    };
    const plan = {
      kind: 'scoped' as const,
      pagePaths: ['/workshop'],
      apiScopes: [{ kind: 'directory' as const }],
    };
    const failure = new Error('scoped cache purge failed');
    routeMocks.resolveConsumerCacheInvalidation.mockResolvedValue(plan);
    routeMocks.revalidateWorkshopConsumerCache.mockRejectedValueOnce(failure);
    const incoming = request();
    incoming.headers.set(
      REGISTRY_CONSUMER_CACHE_REFRESH_HEADER,
      encodeRegistryConsumerCacheRefreshHeader(target),
    );

    expect((await consumerCacheRoute.GET(incoming)).status).toBe(503);

    expect(routeMocks.getWorkshopPublicationRegistryRuntime).toHaveBeenCalledOnce();
    expect(routeMocks.resolveConsumerCacheInvalidation).toHaveBeenCalledExactlyOnceWith(target);
    expect(routeMocks.revalidateWorkshopConsumerCache).toHaveBeenCalledExactlyOnceWith(plan);
  });

  it('keeps the exported headerless route on the existing full refresh', async () => {
    vi.stubEnv('DAOYUAN_ENVIRONMENT', 'preview');
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');
    vi.stubEnv('DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET', previewSecret);

    const response = await consumerCacheRoute.GET(request());

    expect(response.status).toBe(204);
    expect(routeMocks.getWorkshopPublicationRegistryRuntime).not.toHaveBeenCalled();
    expect(routeMocks.resolveConsumerCacheInvalidation).not.toHaveBeenCalled();
    expect(routeMocks.revalidateWorkshopConsumerCache).toHaveBeenCalledExactlyOnceWith();
  });

  it.each([
    '{broken',
    // The Envelope an earlier build sent is not a target this receiver reads.
    JSON.stringify({ schemaVersion: 1, data: { kind: 'requests', requestIds: ['01a17966-175a-723b-a7a4-45951df351da'] } }),
    JSON.stringify({ kind: 'requests', requestIds: ['01a17966-175a-723b-a7a4-45951df351da'], extra: true }),
    JSON.stringify({ kind: 'requests', requestIds: [] }),
    JSON.stringify({ kind: 'requests', requestIds: ['not-an-id'] }),
    JSON.stringify({ kind: 'requests', requestIds: Array.from({ length: 6 }, () => '01a17966-175a-723b-a7a4-45951df351da') }),
  ])('rejects malformed explicit scope before touching caches', async (header) => {
    const incoming = request();
    incoming.headers.set(REGISTRY_CONSUMER_CACHE_REFRESH_HEADER, header);
    const refreshConsumerPages = vi.fn();
    const handler = createWorkshopConsumerCacheRefreshHandler({ environment: previewEnvironment(), refreshConsumerPages });
    expect((await handler(incoming)).status).toBe(400);
    expect(refreshConsumerPages).not.toHaveBeenCalled();
  });

  it('does not acknowledge a revalidation that did not complete, and reports it with the request', async () => {
    const reporter = vi.fn<WorkshopFailureReporter>((error, context) => createSanitizedWorkshopFailure(error, 'cloudflare-worker', context));
    installWorkshopFailureReporter(reporter);
    const failure = new Error('private cache failure');
    const handler = createWorkshopConsumerCacheRefreshHandler({
      environment: previewEnvironment(),
      refreshConsumerPages: async () => {
        throw failure;
      },
    });
    const incoming = request();

    const response = await handler(incoming);
    expect(response.status).toBe(503);
    expect(response.headers.get('X-DaoYuan-Failure-Id')).toBe(reporter.mock.results[0]?.value?.failureId);
    expect(await response.text()).toBe('');
    expect(reporter).toHaveBeenCalledExactlyOnceWith(
      failure, expect.objectContaining({ operation: 'refresh_consumer_cache', httpStatus: 503 }), incoming,
    );
  });
});
