import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodeRegistryConsumerCacheRefreshHeader, REGISTRY_CONSUMER_CACHE_REFRESH_HEADER } from '@daoyuan/registry/domain/consumer-cache-invalidation';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

import {
  projectWorkshopCloudflareMaintenanceRequestFailure,
  refreshWorkshopConsumerPages,
} from './maintenance-request';

const previewSecret = 'cHJldmlldy1pbnRlcm5hbC1tYWludGVuYW5jZS1zZWNyZXQ';
const productionSecret = 'cHJvZHVjdGlvbi1pbnRlcm5hbC1jcm9uLXNlY3JldA';
const requestTarget = {
  kind: 'requests' as const,
  requestIds: ['01a17966-175a-723b-a7a4-45951df351da'],
};

function environment(
  target: 'development' | 'preview' | 'production',
) {
  return {
    DAOYUAN_ENVIRONMENT: target,
    DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
    ...(target === 'preview'
      ? { DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: previewSecret }
      : {}),
    ...(target === 'production'
      ? { CRON_SECRET: productionSecret }
      : {}),
  };
}

describe('Workshop Cloudflare internal maintenance requests', () => {
  afterEach(() => installWorkshopFailureReporter(() => undefined));

  it.each([
    ['preview', previewSecret],
    ['production', productionSecret],
  ] as const)('refreshes %s through the exact authenticated route', async (
    target,
    secret,
  ) => {
    const dispatch = vi.fn(async (request: Request) => {
      expect(request.method).toBe('GET');
      expect(new URL(request.url).pathname).toBe(
        '/workshop/api/internal/maintenance/consumer-cache',
      );
      expect(request.headers.get('authorization')).toBe(`Bearer ${secret}`);
      expect(request.redirect).toBe('manual');
      return new Response(null, { status: 204 });
    });

    await expect(refreshWorkshopConsumerPages(dispatch, environment(target)))
      .resolves.toBeUndefined();
    expect(dispatch).toHaveBeenCalledOnce();
  });

  it('fails closed before dispatch in development or without scoped credentials', async () => {
    const dispatch = vi.fn(async () => new Response(null, { status: 204 }));

    await expect(refreshWorkshopConsumerPages(
      dispatch,
      environment('development'),
    )).rejects.toMatchObject({
      code: 'WORKSHOP_CLOUDFLARE_MAINTENANCE_REQUEST_FAILED',
    });
    await expect(refreshWorkshopConsumerPages(dispatch, {
      ...environment('preview'),
      DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: undefined,
    })).rejects.toMatchObject({
      code: 'WORKSHOP_CLOUDFLARE_MAINTENANCE_REQUEST_FAILED',
    });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('adds a scoped target without changing the existing authenticated GET transport', async () => {
    const dispatch = vi.fn(async (request: Request) => {
      expect(request.method).toBe('GET');
      expect(new URL(request.url).search).toBe('');
      const header = request.headers.get(REGISTRY_CONSUMER_CACHE_REFRESH_HEADER);
      expect(decodeRegistryConsumerCacheRefreshHeader(header!)).toEqual(requestTarget);
      // A previous receiver ignores this additive header and retains its full refresh.
      return new Response(null, { status: 204 });
    });
    await expect(
      refreshWorkshopConsumerPages(dispatch, environment('production'), requestTarget),
    ).resolves.toBeUndefined();
    expect(dispatch).toHaveBeenCalledOnce();
  });

  it.each([
    {
      failure: 'a 503 response',
      answer: async () => new Response(null, { status: 503 }),
      projection: { reason: 'response_rejected', providerStatus: 503 },
    },
    {
      failure: 'a redirect',
      answer: async () => new Response(null, { status: 302, headers: { location: '/' } }),
      projection: { reason: 'response_rejected', providerStatus: 302 },
    },
    {
      // An unconfigured deployment answers before it decodes the scope.
      failure: 'a 404 response',
      answer: async () => new Response(null, { status: 404 }),
      projection: { reason: 'response_rejected', providerStatus: 404 },
    },
    {
      failure: 'a dispatch rejection',
      answer: async (): Promise<Response> => {
        throw new Error('Loopback unavailable');
      },
      projection: { reason: 'dispatch_failed' },
    },
  ])('keeps a scoped refresh refused with $failure for the caller\'s retry', async ({
    answer,
    projection,
  }) => {
    const reporter = vi.fn();
    installWorkshopFailureReporter(reporter);
    const dispatch = vi.fn((_request: Request) => answer());

    const error = await refreshWorkshopConsumerPages(
      dispatch,
      environment('preview'),
      requestTarget,
    ).then(() => null, failure => failure);
    expect(error).toMatchObject({ code: 'WORKSHOP_CLOUDFLARE_MAINTENANCE_REQUEST_FAILED' });
    expect(projectWorkshopCloudflareMaintenanceRequestFailure(error)).toMatchObject(projection);
    expect(dispatch).toHaveBeenCalledOnce();
    expect(
      dispatch.mock.calls[0]?.[0].headers.get(REGISTRY_CONSUMER_CACHE_REFRESH_HEADER),
    ).not.toBeNull();
    expect(reporter).not.toHaveBeenCalled();
  });

  it('falls back once to the headerless full refresh when the receiver cannot decode the scope', async () => {
    const reporter = vi.fn();
    installWorkshopFailureReporter(reporter);
    const dispatch = vi.fn(async (request: Request) => new Response(null, {
      status: request.headers.has(REGISTRY_CONSUMER_CACHE_REFRESH_HEADER) ? 400 : 204,
    }));

    await expect(
      refreshWorkshopConsumerPages(dispatch, environment('preview'), requestTarget),
    ).resolves.toBeUndefined();
    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(
      dispatch.mock.calls[1]?.[0].headers.get(REGISTRY_CONSUMER_CACHE_REFRESH_HEADER),
    ).toBeNull();
    expect(reporter).toHaveBeenCalledExactlyOnceWith(
      expect.any(Error),
      expect.objectContaining({
        level: 'warning',
        operation: 'refresh_scoped_consumer_cache',
        errorProjection: expect.objectContaining({ reason: 'response_rejected', providerStatus: 400 }),
      }),
      undefined,
    );
  });

  it('propagates a failed fallback after an undecodable scope', async () => {
    const dispatch = vi.fn(async (request: Request) => new Response(null, {
      status: request.headers.has(REGISTRY_CONSUMER_CACHE_REFRESH_HEADER) ? 400 : 503,
    }));

    const error = await refreshWorkshopConsumerPages(
      dispatch,
      environment('preview'),
      requestTarget,
    ).then(() => null, failure => failure);
    expect(projectWorkshopCloudflareMaintenanceRequestFailure(error)).toMatchObject({
      reason: 'response_rejected',
      providerStatus: 503,
    });
    expect(dispatch).toHaveBeenCalledTimes(2);
  });

  it('requires the exact successful consumer-cache response', async () => {
    const dispatch = vi.fn(async () => Response.json({ ok: true }));

    const error = await refreshWorkshopConsumerPages(
      dispatch,
      environment('preview'),
    ).then(() => null, failure => failure);
    expect(error).toMatchObject({
      code: 'WORKSHOP_CLOUDFLARE_MAINTENANCE_REQUEST_FAILED',
    });
    expect(projectWorkshopCloudflareMaintenanceRequestFailure(error)).toEqual({
      kind: 'WorkshopCloudflareMaintenanceRequestError',
      code: 'WORKSHOP_CLOUDFLARE_MAINTENANCE_REQUEST_FAILED',
      reason: 'response_rejected',
      providerStatus: 200,
    });
    expect(dispatch).toHaveBeenCalledOnce();
  });

  it('replaces dispatch failures with the bounded maintenance error', async () => {
    const privateDetail = 'private internal dispatch failure';
    const error = await refreshWorkshopConsumerPages(
      async () => {
        throw new Error(privateDetail);
      },
      environment('preview'),
    ).then(() => null, failure => failure);
    expect(error).toEqual(expect.objectContaining({
      code: 'WORKSHOP_CLOUDFLARE_MAINTENANCE_REQUEST_FAILED',
    }));
    expect(String(error)).not.toContain(privateDetail);
    expect(projectWorkshopCloudflareMaintenanceRequestFailure(error)).toEqual({
      kind: 'WorkshopCloudflareMaintenanceRequestError',
      code: 'WORKSHOP_CLOUDFLARE_MAINTENANCE_REQUEST_FAILED',
      reason: 'dispatch_failed',
    });
  });

});
