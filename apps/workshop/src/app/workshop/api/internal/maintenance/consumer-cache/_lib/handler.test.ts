import { describe, expect, it, vi } from 'vitest';

import * as consumerCacheRoute from '../route';
import { createWorkshopConsumerCacheRefreshHandler } from './handler';

const previewSecret =
  'cHJldmlldy1jb25zdW1lci1jYWNoZS1yZWZyZXNoLXNlY3JldA';
const endpoint =
  'https://workshop.internal/workshop/api/internal/maintenance/consumer-cache';

function previewEnvironment() {
  return {
    DAOYUAN_ENVIRONMENT: 'preview',
    VERCEL_ENV: 'preview',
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

  it('does not acknowledge a revalidation that did not complete', async () => {
    const handler = createWorkshopConsumerCacheRefreshHandler({
      environment: previewEnvironment(),
      refreshConsumerPages: async () => {
        throw new Error('private cache failure');
      },
    });

    await expect(handler(request())).rejects.toThrow('private cache failure');
  });
});
