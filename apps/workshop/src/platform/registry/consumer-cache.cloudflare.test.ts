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
import { workshopRegistryPublicCacheTag, type RegistryPublicCacheScope } from '@daoyuan/registry/domain/public-cache-policy';
import { buildAppPageTags } from '../../../node_modules/vinext/dist/server/implicit-tags.js';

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
    ['configuration-shell', buildAppPageTags('/workshop/en/configurations', [], ['workshop', '[locale]', '(site)', '(consumer)', 'configurations'])],
  ]);
  installResponseStorePurge(async ({ tags = [] }) => {
    for (const [key, entryTags] of cache) {
      if (entryTags.some(tag => tags.includes(encodeCloudflareCacheTag(tag)))) cache.delete(key);
    }
    return { backingStoreUpdated: true, edgePurgeAccepted: true };
  });
  await runWithExecutionContext({ waitUntil() {} }, revalidateWorkshopConsumerCache);
  expect([...cache.keys()]).toEqual(['production-api', 'immutable-rd', 'configuration-shell']);
});

it('invalidates only the selected localized page paths and API dependencies across representations', async () => {
  const cache = new Map<string, string[]>();
  const packagePath = '/workshop/packages/mod%3Apub_one.example';
  const historicalPath = `${packagePath}/releases/1.0.0%2Bbuild.1`;
  const publisherPath = '/workshop/publishers/pub_one';
  const paths = ['/workshop', packagePath, historicalPath, publisherPath, '/workshop/packages/mod%3Apub_two.other', '/workshop/publishers/pub_two', '/workshop/configurations'];
  for (const locale of ['en', 'zh']) {
    for (const path of paths) {
      const localized = `/workshop/${locale}${path.slice('/workshop'.length)}`;
      for (const representation of ['html', 'rsc', 'loading-shell']) {
        cache.set(`${localized}:${representation}`, buildAppPageTags(localized, [], ['workshop', '[locale]', '(site)', '(consumer)', ...path.split('/').slice(2)]));
      }
    }
  }
  const tag = (scope: RegistryPublicCacheScope) => workshopRegistryPublicCacheTag('preview', scope);
  const packageId = 'mod:pub_one.example';
  const addApi = (key: string, scopes: readonly RegistryPublicCacheScope[]) => cache.set(key, [workshopRegistryPublicCacheTag('preview'), ...scopes.map(tag)]);
  addApi('directory-query', [{ kind: 'directory' }]);
  addApi('directory-cursor', [{ kind: 'directory' }]);
  addApi('targets', [{ kind: 'targets' }]);
  addApi('current-package', [{ kind: 'package', packageId }, { kind: 'package-summary', packageId }]);
  addApi('package-history', [{ kind: 'package', packageId }, { kind: 'package-history', packageId }]);
  addApi('existing-exact-release', [{ kind: 'package', packageId }, { kind: 'release-availability', packageId, version: '1.0.0' }]);
  addApi('existing-readme', [{ kind: 'package', packageId }]);
  addApi('unrelated-package', [{ kind: 'package-summary', packageId: 'mod:pub_two.other' }]);
  let purgeCount = 0;
  installResponseStorePurge(async ({ tags = [] }) => {
    purgeCount += 1;
    for (const [key, entryTags] of cache) {
      if (entryTags.some(entryTag => tags.includes(encodeCloudflareCacheTag(entryTag)))) cache.delete(key);
    }
    return { backingStoreUpdated: true, edgePurgeAccepted: true };
  });

  await runWithExecutionContext({ waitUntil() {} }, () => revalidateWorkshopConsumerCache({
    kind: 'scoped',
    pagePaths: ['/workshop', packagePath, historicalPath, publisherPath],
    apiScopes: [{ kind: 'directory' }, { kind: 'targets' }, { kind: 'package-summary', packageId }, { kind: 'package-history', packageId }],
  }));

  expect([...cache.keys()].filter(key => key.startsWith('/workshop/'))).toEqual(
    ['en', 'zh'].flatMap(locale => ['/workshop/packages/mod%3Apub_two.other', '/workshop/publishers/pub_two', '/workshop/configurations'].flatMap(path => ['html', 'rsc', 'loading-shell'].map(representation => `/workshop/${locale}${path.slice('/workshop'.length)}:${representation}`))),
  );
  expect([...cache.keys()].filter(key => !key.startsWith('/workshop/'))).toEqual(['existing-exact-release', 'existing-readme', 'unrelated-package']);
  expect(purgeCount).toBe(1);
});

it('rejects a failed scoped page/API batch so its caller can retry the whole refresh', async () => {
  installResponseStorePurge(async () => ({ backingStoreUpdated: true, edgePurgeAccepted: false }));
  await expect(revalidateWorkshopConsumerCache({
    kind: 'scoped', pagePaths: ['/workshop/packages/mod%3Apub_one.example'],
    apiScopes: [{ kind: 'package-summary', packageId: 'mod:pub_one.example' }],
  })).rejects.toThrow('Cloudflare cache purge failed');
});

it('leaves all cached projections intact for descriptor-only refresh plans', async () => {
  const purge = vi.fn(async () => ({ backingStoreUpdated: true, edgePurgeAccepted: true }));
  installResponseStorePurge(purge);
  await revalidateWorkshopConsumerCache({ kind: 'none' });
  expect(purge).not.toHaveBeenCalled();
});

it('rejects failed API-tag purge even after the page purge was accepted', async () => {
  installResponseStorePurge(async ({ tags = [] }) => ({
    backingStoreUpdated: true,
    edgePurgeAccepted: !tags.includes(encodeCloudflareCacheTag('workshop-registry-public:v1:preview')),
  }));
  const pending = runWithExecutionContext({ waitUntil() {} }, revalidateWorkshopConsumerCache);
  await expect(pending).rejects.toThrow('Cloudflare cache purge failed');
});
