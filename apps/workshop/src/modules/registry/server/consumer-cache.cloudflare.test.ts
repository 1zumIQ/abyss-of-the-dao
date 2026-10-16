import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import createResponseStoreCdnCacheAdapter from '@vinext/cloudflare/cache/response-store-cdn.runtime';
import { encodeCloudflareCacheTag } from '@vinext/cloudflare/cache/cdn-adapter.runtime';
import { getCdnCacheAdapter, setCdnCacheAdapter } from 'vinext/shims/cdn-cache';
import { runWithExecutionContext } from 'vinext/shims/request-context';
import { installResponseStorePurge } from '#test/response-store';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('next/cache', () => import('vinext/shims/cache'));
vi.mock('#workshop/provider/cache-invalidation', () => vi.importActual<Record<string, unknown>>(
  pathToFileURL(resolve(process.cwd(), 'src/platform/providers/cloudflare/cache-invalidation.ts')).href,
));
vi.mock('#workshop/provider/runtime-environment', () => vi.importActual<Record<string, unknown>>(
  pathToFileURL(resolve(process.cwd(), 'src/platform/providers/cloudflare/runtime-environment.ts')).href,
));

import { revalidateWorkshopConsumerCache } from './consumer-cache';
import { buildAppPageTags } from '../../../../node_modules/vinext/dist/server/implicit-tags.js';

let previous: ReturnType<typeof getCdnCacheAdapter>;
beforeEach(() => {
  previous = getCdnCacheAdapter();
  setCdnCacheAdapter(createResponseStoreCdnCacheAdapter({}));
  vi.stubEnv('DAOYUAN_ENVIRONMENT', 'preview');
});
afterEach(() => { setCdnCacheAdapter(previous); vi.unstubAllEnvs(); });

it('purges both page locales and public API variants in the same Worker cache scope', async () => {
  const cache = new Map([
    ...['en', 'zh'].map(locale => [
      `/workshop/${locale}`,
      buildAppPageTags(`/workshop/${locale}`, [], ['workshop', '[locale]', '(site)', '(consumer)']),
    ] as const),
    ['/workshop/api/registry/packages?query=one', ['workshop-registry-public:v1:preview']],
    ['/workshop/api/registry/packages?cursor=two', ['workshop-registry-public:v1:preview']],
    ['/workshop/api/registry/publishers/one', ['workshop-registry-public:v1:preview']],
    ['production-api', ['workshop-registry-public:v1:production']],
    ['immutable-rd', ['immutable-object']],
  ]);
  installResponseStorePurge(async ({ tags = [] }) => {
    for (const [key, entryTags] of cache) {
      if (entryTags.some(tag => tags.includes(encodeCloudflareCacheTag(tag)))) cache.delete(key);
    }
    return { backingStoreUpdated: true, edgePurgeAccepted: true };
  });
  await runWithExecutionContext({ waitUntil() {} }, revalidateWorkshopConsumerCache);
  expect([...cache.keys()]).toEqual(['production-api', 'immutable-rd']);
});

it('rejects failed API-tag purge even after the page purge was accepted', async () => {
  installResponseStorePurge(async ({ tags = [] }) => ({
    backingStoreUpdated: true,
    edgePurgeAccepted: !tags.includes(encodeCloudflareCacheTag('workshop-registry-public:v1:preview')),
  }));
  const pending = runWithExecutionContext({ waitUntil() {} }, revalidateWorkshopConsumerCache);
  await expect(pending).rejects.toThrow('Cloudflare cache purge failed');
});
