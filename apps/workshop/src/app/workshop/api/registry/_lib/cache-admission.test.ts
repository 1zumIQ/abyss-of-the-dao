// @vitest-environment node

import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import createResponseStoreCdnCacheAdapter from '@vinext/cloudflare/cache/response-store-cdn.runtime';
import { encodeCloudflareCacheTag } from '@vinext/cloudflare/cache/cdn-adapter.runtime';
import { getCdnCacheAdapter, setCdnCacheAdapter } from 'vinext/shims/cdn-cache';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runCdnRoute } from '#test/vinext-cdn-admission';
import { installResponseStorePurge } from '#test/response-store';
import { revalidateWorkshopConsumerCache } from '@/platform/registry/consumer-cache';
import { createWorkshopConsumerCacheRefreshHandler } from '@/app/workshop/api/internal/maintenance/consumer-cache/_lib/handler';
import { WorkshopRegistryError } from '@daoyuan/registry/domain/errors';
import { workshopEntryPreviewApiPath } from '@daoyuan/registry/domain/preview-route';
import { createWorkshopEntryPreviewHttpHandler } from '@/platform/registry/entry-preview-http';
import { createWorkshopOpeningDirectoryHttpHandler } from '@/platform/registry/opening-directory-http';
import { createWorkshopAccessProxy } from '@/platform/access/proxy';
import { workshopModalAssetCodecV4 } from '@daoyuan/domain/modal-asset';
import { createWorkshopModalTestDocument, workshopModalTestIds } from '@daoyuan/registry/testing/modal-asset-fixture';
import { createDownloadRankingHttpHandlers } from './download-ranking-handler';
import { createWikiPackagePublicationHttpHandler } from '../packages/[packageId]/wiki/_lib/handler';
import type { DownloadRankingSnapshotRead } from '@daoyuan/registry/server/download-rankings';
import { createWorkshopRegistryHttpHandlers } from './handlers';
import { createWorkshopHeadHandler } from '@/app/workshop/api/_lib/head';
import { dynamic } from '../packages/route';
import { dynamic as countsMode } from '../downloads/counts/route';
import { dynamic as rankingsMode } from '../downloads/rankings/route';
import { dynamic as packageMode } from '../packages/[packageId]/downloads/route';
import { serviceWith, packageId, publisherId, version, packageParams, releaseParams, publisherParams } from './__tests__/registry-fixture';
import { buildAppPageTags } from '../../../../../../node_modules/vinext/dist/server/implicit-tags.js';

vi.mock('next/cache', () => import('vinext/shims/cache'));
vi.mock('#workshop/provider/cache-invalidation', () => vi.importActual<Record<string, unknown>>(
  pathToFileURL(resolve(process.cwd(), 'src/platform/providers/cloudflare/cache-invalidation.ts')).href,
));
vi.mock('#workshop/provider/cache-headers', () => vi.importActual<Record<string, unknown>>(
  pathToFileURL(resolve(process.cwd(), 'src/platform/providers/cloudflare/cache-headers.ts')).href,
));
const { config } = await vi.importActual<{ config: { matcher: readonly string[] } }>(
  pathToFileURL(resolve(process.cwd(), 'src/proxy.ts')).href,
);
const environment = { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true', DAOYUAN_ENVIRONMENT: 'preview' };
let previous: ReturnType<typeof getCdnCacheAdapter>;
beforeEach(() => { previous = getCdnCacheAdapter(); setCdnCacheAdapter(createResponseStoreCdnCacheAdapter({})); vi.stubEnv('DAOYUAN_ENVIRONMENT', 'preview'); });
afterEach(() => { setCdnCacheAdapter(previous); vi.unstubAllEnvs(); });

const packagePath = `/workshop/api/registry/packages/${encodeURIComponent(packageId)}`;
const releasePath = `${packagePath}/releases/${version}`;
const publisherPath = `/workshop/api/registry/publishers/${publisherId}`;
const handlers = createWorkshopRegistryHttpHandlers({ environment, getRequestService: () => serviceWith() });
const cases: Array<[string, (request: Request) => Promise<Response>]> = [
  ['/workshop/api/registry/packages?limit=5', handlers.listPackages],
  [packagePath, (req) => handlers.getLatestPackage(req, packageParams)],
  [`${packagePath}/releases`, (req) => handlers.getReleaseHistory(req, packageParams)],
  [releasePath, (req) => handlers.getExactRelease(req, releaseParams)],
  [`${releasePath}/readme`, (req) => handlers.getReleaseReadme(req, releaseParams)],
  [`${releasePath}/readme/raw`, (req) => handlers.getReleaseReadmeRaw(req, releaseParams)],
  [`${releasePath}/browse?kind=search&offset=0`, (req) => handlers.getReleaseBrowse(req, releaseParams)],
  [`${releasePath}/entries`, (req) => handlers.getReleaseEntries(req, releaseParams)],
  [`${releasePath}/assets`, (req) => handlers.getReleaseAssets(req, releaseParams)],
  [`${releasePath}/relations`, (req) => handlers.getReleaseRelations(req, releaseParams)],
  [publisherPath, (req) => handlers.getPublisher(req, publisherParams)],
  [`${publisherPath}/packages`, (req) => handlers.listPublisherPackages(req, publisherParams)],
  ['/workshop/api/registry/targets?query=core', handlers.listTargets],
];

async function read(path: string, handler: (request: Request) => Promise<Response>, method: 'GET' | 'HEAD' = 'GET') {
  return runCdnRoute(new Request(`https://workshop.example${path}`, { method, headers: { Accept: 'application/json' } }), {
    middleware: { config, proxy: createWorkshopAccessProxy({ environment, readAccess: async () => ({ kind: 'unauthenticated' }) }) },
    dynamic,
    handler: method === 'HEAD' ? createWorkshopHeadHandler(handler) : handler,
  });
}

describe('published Registry final CDN responses', () => {
  it.each(['directory', 'entry'] as const)('admits only successful published Production %s previews to the existing public cache', async kind => {
    const params = workshopModalTestIds;
    const path = kind === 'directory' ? '/workshop/api/registry/opening-directory' : workshopEntryPreviewApiPath(params);
    const production = { ...environment, DAOYUAN_ENVIRONMENT: 'production' };
    const asset = workshopModalAssetCodecV4.encode({
      type: 'workshop', ...params, entryType: 'character', document: createWorkshopModalTestDocument(),
    });
    const authorize = vi.fn();
    const entryHandler = createWorkshopEntryPreviewHttpHandler({ environment: production, authorize, loadEntry: async () => asset });
    const handler = kind === 'directory'
      ? createWorkshopOpeningDirectoryHttpHandler({ environment: production, authorize, loadDirectory: async () => '{"published":true}' })
      : (request: Request) => entryHandler(request, params);
    const expectedTags = (await handler(new Request(`https://workshop.example${path}`))).headers.get('cache-tag');
    for (const method of ['GET', 'HEAD'] as const) {
      const response = await runCdnRoute(new Request(`https://workshop.example${path}`, { method }), {
        middleware: { config, proxy: createWorkshopAccessProxy({ environment: production, readAccess: authorize }) }, dynamic, handler,
      });
      expect(response.status).toBe(200);
      expect(response.headers.get('cloudflare-cdn-cache-control') ?? response.headers.get('cdn-cache-control')).toMatch(/(?:s-maxage|max-age)=31536000(?:,|$)/u);
      expect(response.headers.get('cache-tag')).toBe(expectedTags);
      expect(response.headers.get('cache-tag')?.split(',')).toContain(encodeCloudflareCacheTag('workshop-registry-public:v1:production'));
      expect(response.headers.get('set-cookie')).toBeNull();
      if (method === 'HEAD') expect(await response.text()).toBe('');
    }
    expect(authorize).not.toHaveBeenCalled();
  });
  it.each(cases)('preserves long-lived policy and tag for anonymous %s', async (path, handler) => {
    const expectedTags = (await handler(new Request(`https://workshop.example${path}`))).headers.get('cache-tag');
    for (const method of ['GET', 'HEAD'] as const) {
      const response = await read(path, handler, method);
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate');
      expect(response.headers.get('cloudflare-cdn-cache-control') ?? response.headers.get('cdn-cache-control')).toMatch(/(?:s-maxage|max-age)=31536000(?:,|$)/u);
      expect(response.headers.get('cache-tag')).toBe(expectedTags);
      expect(response.headers.get('cache-tag')?.split(',')).toContain(encodeCloudflareCacheTag('workshop-registry-public:v1:preview'));
      if (method === 'HEAD') expect(await response.text()).toBe('');
    }
  });

  it('does not cache invalid requests or a disabled service', async () => {
    const invalid = await read('/workshop/api/registry/packages?private=value', handlers.listPackages);
    expect(invalid.status).toBe(400);
    expect(invalid.headers.get('cache-control')).toContain('no-store');
    expect(invalid.headers.get('cache-tag')).toBeNull();
    const disabled = createWorkshopRegistryHttpHandlers({ environment: { ...environment, DAOYUAN_WORKSHOP_ZONE_ENABLED: 'false' }, getRequestService: () => { throw new Error('disabled service accessed'); } });
    const response = await read('/workshop/api/registry/packages', disabled.listPackages);
    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.headers.get('cache-tag')).toBeNull();
  });

  it.each(['Cookie', 'Authorization'])('does not fill a shared entry from a cold %s request', async header => {
    const response = await runCdnRoute(new Request('https://workshop.example/workshop/api/registry/packages', {
      headers: { [header]: 'private-input' },
    }), {
      middleware: { config, proxy: createWorkshopAccessProxy({ environment, readAccess: async () => ({ kind: 'unauthenticated' }) }) },
      handler: handlers.listPackages, dynamic,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('cloudflare-cdn-cache-control')).toContain('no-store');
    expect(response.headers.get('cache-tag')).toBeNull();
  });

  it.each([
    ['Set-Cookie', 'session=private'],
    ['Vary', 'X-Private-Variant'],
    ['Cloudflare-CDN-Cache-Control', 'no-store'],
  ])('keeps %s authoritative over an explicit public route policy', async (header, value) => {
    const response = await read('/workshop/api/registry/packages?query=public', async request => new Response(
      new URL(request.url).search,
      { headers: {
        'Cache-Control': 'public, max-age=0, must-revalidate',
        'Cloudflare-CDN-Cache-Control': 'public, max-age=60',
        [header]: value,
      } },
    ));
    expect(response.headers.get('cloudflare-cdn-cache-control')).toContain('no-store');
    expect(response.headers.get('cache-tag')).toBeNull();
  });

  it.each([['PACKAGE_NOT_FOUND', 404], ['REGISTRY_UNAVAILABLE', 503]] as const)('does not cache %s after the public route is admitted', async (code, status) => {
    const unavailable = createWorkshopRegistryHttpHandlers({ environment, getRequestService: () => serviceWith({
      getLatestPackage: async () => { throw new WorkshopRegistryError(code, 'private details'); },
    }) });
    const response = await read(packagePath, (request) => unavailable.getLatestPackage(request, packageParams));
    expect(response.status).toBe(status);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.headers.get('cache-tag')).toBeNull();
    expect(await response.text()).not.toContain('private details');
  });

  it.each(['directory', 'entry'] as const)('keeps %s preview responses private and authenticates before reading content', async (kind) => {
    const params = workshopModalTestIds;
    const path = kind === 'directory' ? '/workshop/api/registry/opening-directory' : workshopEntryPreviewApiPath(params);
    const asset = workshopModalAssetCodecV4.encode({
      type: 'workshop', packageId: params.packageId, version: params.version,
      entryId: params.entryId, entryType: 'character', document: createWorkshopModalTestDocument(),
    });
    for (const allowed of [false, true]) {
      const authorize = async () => ({ kind: allowed ? 'allowed' as const : 'unauthenticated' as const });
      const loadDirectory = vi.fn(async () => '{"protected":"directory"}');
      const loadEntry = vi.fn(async () => asset);
      const entryHandler = createWorkshopEntryPreviewHttpHandler({ environment, authorize, loadEntry });
      const handler = kind === 'directory'
        ? createWorkshopOpeningDirectoryHttpHandler({ environment, authorize, loadDirectory })
        : (request: Request) => entryHandler(request, params);
      for (const method of ['GET', 'HEAD'] as const) {
        const response = await runCdnRoute(new Request(`https://workshop.example${path}`, {
          method, headers: { Accept: 'application/json' },
        }), {
          middleware: { config, proxy: createWorkshopAccessProxy({ environment, readAccess: async () => ({ kind: 'unauthenticated' }) }) },
          dynamic, handler,
        });
        expect(response.status).toBe(allowed ? 200 : 401);
        // The response remains private and cannot enter shared storage.
        expect(response.headers.get('cache-control')).toContain('no-store');
        expect(response.headers.get('cloudflare-cdn-cache-control') ?? 'no-store').toContain('no-store');
        expect(response.headers.get('cdn-cache-control')).toBeNull();
        expect(response.headers.get('cache-tag')).toBeNull();
        if (method === 'HEAD') expect(await response.text()).toBe('');
      }
      expect(kind === 'directory' ? loadDirectory : loadEntry).toHaveBeenCalledTimes(allowed ? 2 : 0);
    }
  });
});

it.each(['api', 'page'])('awaits %s tag purge before maintenance succeeds, then retries safely', async (rejectedCache) => {
  const queryPaths = ['/workshop/api/registry/packages?query=one', '/workshop/api/registry/packages?query=two'];
  const cached = new Map<string, string[]>();
  for (const path of queryPaths) {
    const response = await read(path, handlers.listPackages);
    cached.set(path, response.headers.get('cache-tag')!.split(','));
  }
  for (const locale of ['en', 'zh']) {
    cached.set(`/workshop/${locale}`, buildAppPageTags(
      `/workshop/${locale}`, [], ['workshop', '[locale]', '(site)', '(consumer)', '(registry)'],
    ).map(encodeCloudflareCacheTag));
  }
  cached.set('production', ['workshop-registry-public:v1:production']);
  const apiTag = cached.get(queryPaths[0])![0];
  const pageTag = encodeCloudflareCacheTag('_N_T_/workshop/[locale]/(site)/(consumer)/(registry)/layout');
  let rejectApi = true;
  const context = { waitUntil() {} };
  installResponseStorePurge(async ({ tags = [] }) => {
    if (rejectApi && tags.includes(rejectedCache === 'api' ? apiTag : pageTag)) return { backingStoreUpdated: true, edgePurgeAccepted: false };
    for (const [key, entryTags] of cached) if (entryTags.some(tag => tags.includes(tag))) cached.delete(key);
    return { backingStoreUpdated: true, edgePurgeAccepted: true };
  });
  const secret = 'cHJldmlldy1jb25zdW1lci1jYWNoZS1yZWZyZXNoLXNlY3JldA';
  const maintenance = createWorkshopConsumerCacheRefreshHandler({
    environment: { ...environment, DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: secret },
    refreshConsumerPages: () => revalidateWorkshopConsumerCache(),
  });
  const failures: Error[] = [];
  const refresh = () => runCdnRoute(new Request('https://workshop.example/workshop/api/internal/maintenance/consumer-cache', {
    headers: { Authorization: `Bearer ${secret}` },
  }), {
    middleware: { config, proxy: createWorkshopAccessProxy({ environment, readAccess: async () => ({ kind: 'unauthenticated' }) }) },
    handler: maintenance, dynamic, context, onError: (error) => failures.push(error),
  });
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const failure = await refresh();
    // The route answers its own purge; the framework purges the pages after the route returned.
    expect(failure.status).toBe(rejectedCache === 'api' ? 503 : 500);
    expect(failure.headers.get('cache-control')).toContain('no-store');
    expect(failures).toHaveLength(rejectedCache === 'api' ? 0 : 1);
    expect(logged).toHaveBeenCalledTimes(rejectedCache === 'api' ? 0 : 1);
    if (rejectedCache === 'api') {
      expect(cached.has(queryPaths[0])).toBe(true);
      expect(cached.has(queryPaths[1])).toBe(true);
    } else {
      expect(cached.has('/workshop/en')).toBe(true);
      expect(cached.has('/workshop/zh')).toBe(true);
    }
    rejectApi = false;
    const success = await refresh();
    expect(success.status).toBe(204);
    expect(success.headers.get('cache-control')).toContain('no-store');
    expect([...cached.keys()]).toEqual(['production']);
  } finally { logged.mockRestore(); }
});


it('validates download statistics without admitting responses to shared storage', async () => {
  const asOf = '2026-09-08T00:00:00.000Z';
  let remaining = 7;
  const cache = (): DownloadRankingSnapshotRead => ({
    snapshot: { asOf, registryIdentity: 'a'.repeat(64), rankedPackageIds: [packageId], visiblePackageCounts: { [packageId]: 4 } },
    sharedMaxAgeSeconds: remaining, authorityAgeSeconds: 4, cacheTag: 'workshop-artifact-download-rankings:v1:preview',
  });
  const statistics = createDownloadRankingHttpHandlers({ environment, service: {
    readPage: async ({ pageNumber, pageSize }) => ({ data: { asOf, pn: pageNumber, ps: pageSize, totalItems: 1, items: [{ rank: 1, packageId, downloadCount: 4 }] }, cache: cache() }),
    readPackage: async (id) => ({ data: { asOf, packageId: id, downloadCount: 4 }, cache: cache() }),
    readPackages: async (ids) => ({ data: { asOf, items: ids.map((id) => ({ packageId: id, downloadCount: 4 })) }, cache: cache() }),
  } });
  const statisticsCases: Array<[string, (request: Request) => Promise<Response>, string]> = [
    ['/workshop/api/registry/downloads/rankings?pn=1&ps=20', statistics.rankings, rankingsMode],
    [`/workshop/api/registry/downloads/counts?packageId=${encodeURIComponent(packageId)}`, statistics.packageCounts, countsMode],
    [`${packagePath}/downloads`, (request) => statistics.packageCount(request, packageParams), packageMode],
  ];
  for (const [path, handler, mode] of statisticsCases) {
    const request = (method: string, headers?: HeadersInit) => runCdnRoute(new Request(`https://workshop.example${path}`, { method, headers }), {
      middleware: { config, proxy: createWorkshopAccessProxy({ environment, readAccess: async () => ({ kind: 'unauthenticated' }) }) },
      dynamic: mode, handler,
    });
    const response = await request('GET');
    expect(response.status).toBe(200);
    expect(response.headers.get('cloudflare-cdn-cache-control')).toContain('no-store');
    expect(response.headers.get('cache-tag')).toBeNull();
    expect(response.headers.get('x-daoyuan-authority-as-of')).toBe(asOf);
    const etag = response.headers.get('etag')!;
    const head = await request('HEAD');
    expect(head.headers.get('etag')).toBe(etag);
    expect(await head.text()).toBe('');
    const validated = await request('GET', { 'If-None-Match': etag });
    expect(validated.status).toBe(304);
    expect(await validated.text()).toBe('');
  }
  remaining = 0;
  const stale = await statistics.rankings(new Request(`https://workshop.example${statisticsCases[0][0]}`));
  expect(stale.status).toBe(200);
  expect(stale.headers.get('cache-control')).toContain('no-store');
  expect(stale.headers.get('cache-tag')).toBeNull();
});

it('shares the Wiki publication answer for the Wiki pointer TTL', async () => {
  const wiki = createWikiPackagePublicationHttpHandler({
    environment, readPublished: async () => ({ entries: [] }), readContentVersions: async () => new Map(),
  });
  for (const method of ['GET', 'HEAD'] as const) {
    const response = await read(`${packagePath}/wiki`, (request) => wiki(request, packageParams), method);
    expect(response.status).toBe(200);
    expect(response.headers.get('cloudflare-cdn-cache-control') ?? response.headers.get('cdn-cache-control')).toMatch(/(?:s-maxage|max-age)=60(?:,|$)/u);
    expect(response.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate');
  }
});
