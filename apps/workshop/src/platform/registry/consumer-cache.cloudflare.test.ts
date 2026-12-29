import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import createResponseStoreCdnCacheAdapter from '@vinext/cloudflare/cache/response-store-cdn.runtime';
import { encodeCloudflareCacheTag } from '@vinext/cloudflare/cache/cdn-adapter.runtime';
import { getRewrittenUrl } from 'next/experimental/testing/server';
import { NextRequest, NextResponse } from 'next/server';
import { getCdnCacheAdapter, setCdnCacheAdapter } from 'vinext/shims/cdn-cache';
import { runWithExecutionContext } from 'vinext/shims/request-context';
import { installResponseStorePurge } from '#test/response-store';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('next/cache', () => import('vinext/shims/cache'));
vi.mock('#workshop/provider/cache-invalidation', () => vi.importActual<Record<string, unknown>>(
  pathToFileURL(resolve(process.cwd(), 'src/platform/providers/cloudflare/cache-invalidation.ts')).href,
));

const { createWorkshopLocaleProxy } = await vi.importActual<{
  createWorkshopLocaleProxy: typeof import('@/proxy').createWorkshopLocaleProxy;
}>(pathToFileURL(resolve(process.cwd(), 'src/proxy.ts')).href);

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
      buildAppPageTags(`/workshop/${locale}`, [], ['workshop', '[locale]', '(site)', '(consumer)', '(registry)']),
    ] as const),
    ['/workshop/sitemap.xml', buildAppPageTags('/workshop/sitemap.xml', [], ['workshop', 'sitemap.xml'])],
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

it('purges canonical page aliases and only the API dependencies at each visibility boundary', async () => {
  const cache = new Map<string, string[]>();
  const packagePath = '/workshop/packages/mod%3Apub_one.example';
  const historicalPath = `${packagePath}/releases/1.0.0`;
  const publisherPath = '/workshop/publishers/pub_one';
  const consumerSegments = ['workshop', '[locale]', '(site)', '(consumer)', '(registry)'];
  const pages = [
    { affected: true, paths: ['/workshop'], routeSegments: consumerSegments },
    {
      affected: true,
      paths: [packagePath, packagePath.replace('%3A', ':'), packagePath.replace('%3A', '%3a')],
      routeSegments: [...consumerSegments, 'packages', '[packageId]'],
    },
    {
      affected: true,
      paths: [
        historicalPath,
        historicalPath.replace('%3A', ':'),
        historicalPath.replace('%3A', '%3a'),
      ],
      routeSegments: [...consumerSegments, 'packages', '[packageId]', 'releases', '[version]'],
    },
    {
      affected: true,
      paths: [publisherPath, publisherPath.replace('/publishers/p', '/publishers/%70')],
      routeSegments: [...consumerSegments, 'publishers', '[publisherId]'],
    },
    {
      affected: false,
      paths: ['/workshop/packages/mod%3Apub_two.other'],
      routeSegments: [...consumerSegments, 'packages', '[packageId]'],
    },
    {
      affected: false,
      paths: ['/workshop/publishers/pub_two'],
      routeSegments: [...consumerSegments, 'publishers', '[publisherId]'],
    },
    {
      affected: false,
      paths: ['/workshop/configurations'],
      routeSegments: ['workshop', '[locale]', '(site)', '(consumer)', 'configurations'],
    },
  ] as const;
  const localeProxy = createWorkshopLocaleProxy(async () => NextResponse.next());
  const retainedPageKeys: string[] = [];
  for (const locale of ['en', 'zh']) {
    for (const page of pages) {
      for (const path of page.paths) {
        const response = await localeProxy(new NextRequest(`https://workshop.example${path}`, {
          headers: { 'Accept-Language': locale },
        }));
        const rewrite = getRewrittenUrl(response);
        if (rewrite === null) throw new Error(`Expected localized rewrite for ${path}`);
        const localized = new URL(rewrite).pathname;
        const key = `page:${locale}:${path}`;
        cache.set(key, buildAppPageTags(localized, [], page.routeSegments));
        if (!page.affected) retainedPageKeys.push(key);
      }
    }
  }
  const tag = (scope: RegistryPublicCacheScope) => workshopRegistryPublicCacheTag('preview', scope);
  const packageId = 'mod:pub_one.example';
  const addApi = (key: string, scopes: readonly RegistryPublicCacheScope[]) => cache.set(key, [workshopRegistryPublicCacheTag('preview'), ...scopes.map(tag)]);
  const sitemapPath = '/workshop/sitemap.xml';
  cache.set(sitemapPath, buildAppPageTags(sitemapPath, [], ['workshop', 'sitemap.xml']));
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
  const refresh = (plan: Parameters<typeof revalidateWorkshopConsumerCache>[0]) => (
    runWithExecutionContext({ waitUntil() {} }, () => revalidateWorkshopConsumerCache(plan))
  );
  const pageKeys = () => [...cache.keys()].filter(key => key.startsWith('page:')).sort();
  const apiKeys = () => [...cache.keys()].filter(key => !key.startsWith('page:')).sort();

  await refresh({
    kind: 'scoped',
    pagePaths: [packagePath],
    apiScopes: [],
  });
  expect(cache.has(sitemapPath)).toBe(true);

  await refresh({
    kind: 'scoped',
    pagePaths: ['/workshop', packagePath, historicalPath, publisherPath],
    apiScopes: [{ kind: 'directory' }, { kind: 'targets' }, { kind: 'package-summary', packageId }, { kind: 'package-history', packageId }],
  });

  expect(apiKeys()).toEqual(['existing-exact-release', 'existing-readme', 'unrelated-package']);
  expect(purgeCount).toBe(2);

  await refresh({
    kind: 'scoped',
    pagePaths: [],
    apiScopes: [{ kind: 'release-availability', packageId, version: '1.0.0' }],
  });
  expect(apiKeys()).toEqual(['existing-readme', 'unrelated-package']);
  expect(purgeCount).toBe(3);

  await refresh({
    kind: 'scoped',
    pagePaths: [],
    apiScopes: [{ kind: 'package', packageId }],
  });
  expect(pageKeys()).toEqual([...retainedPageKeys].sort());
  expect(apiKeys()).toEqual(['unrelated-package']);
  expect(purgeCount).toBe(4);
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
