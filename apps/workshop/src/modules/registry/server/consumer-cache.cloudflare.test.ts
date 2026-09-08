import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CloudflareCdnCacheAdapter } from '@vinext/cloudflare/cache/cdn-adapter.runtime';
import { getCdnCacheAdapter, setCdnCacheAdapter } from 'vinext/shims/cdn-cache';
import { runWithExecutionContext } from 'vinext/shims/request-context';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('next/cache', () => import('vinext/shims/cache'));
vi.mock('#workshop/provider/cache-invalidation', () => vi.importActual<Record<string, unknown>>(
  pathToFileURL(resolve(process.cwd(), 'src/platform/providers/cloudflare/cache-invalidation.ts')).href,
));
vi.mock('#workshop/provider/runtime-environment', () => vi.importActual<Record<string, unknown>>(
  pathToFileURL(resolve(process.cwd(), 'src/platform/providers/cloudflare/runtime-environment.ts')).href,
));

import { revalidateWorkshopConsumerCache } from './consumer-cache';

let previous: ReturnType<typeof getCdnCacheAdapter>;
beforeEach(() => {
  previous = getCdnCacheAdapter();
  setCdnCacheAdapter(new CloudflareCdnCacheAdapter());
  vi.stubEnv('DAOYUAN_ENVIRONMENT', 'preview');
});
afterEach(() => { setCdnCacheAdapter(previous); vi.unstubAllEnvs(); });

it('purges page and all public API variants in the same Worker cache scope', async () => {
  const cache = new Map([
    ['/workshop', '_N_T_/workshop/(consumer)/layout'],
    ['/workshop/api/registry/packages?query=one', 'workshop-registry-public:v1:preview'],
    ['/workshop/api/registry/packages?cursor=two', 'workshop-registry-public:v1:preview'],
    ['/workshop/api/registry/publishers/one', 'workshop-registry-public:v1:preview'],
    ['production-api', 'workshop-registry-public:v1:production'],
    ['immutable-rd', 'immutable-object'],
  ]);
  await runWithExecutionContext({
    waitUntil() {},
    cache: { purge: async ({ tags }: { tags: string[] }) => {
      for (const [key, tag] of cache) if (tags.includes(tag)) cache.delete(key);
      return { success: true, errors: [] };
    } },
  }, revalidateWorkshopConsumerCache);
  expect([...cache.keys()]).toEqual(['production-api', 'immutable-rd']);
});

it('rejects failed API-tag purge even after the page purge was accepted', async () => {
  const pending = runWithExecutionContext({
    waitUntil() {},
    cache: { purge: async ({ tags }: { tags: string[] }) => (
      tags.includes('workshop-registry-public:v1:preview')
        ? { success: false, errors: [{ code: 10001, message: 'unavailable' }] }
        : { success: true, errors: [] }
    ) },
  }, revalidateWorkshopConsumerCache);
  await expect(pending).rejects.toThrow('Cloudflare cache purge failed');
});
