// @vitest-environment node

import { ACTIVE_APPLAUSE_CHARACTERS } from '@daoyuan/content/character/registry';
import { catalogSearchManifestCodec } from '@daoyuan/content/search';
import { wikiDatasetKeys, wikiDatasetManifestCodec } from '@daoyuan/content/wiki-dataset';
import { getBeijingPeriods } from '@daoyuan/applause/domain';
import { APPLAUSE_ORIGIN_AGE_HEADER, APPLAUSE_SCHEMA_VERSION } from '@daoyuan/applause/protocol';
import { catalogSearchRevisions } from '@daoyuan/data/search-metadata';
import { generatedCatalogSource } from '@daoyuan/data/testing/generated-catalog';
import { createVinextResponseStoreHandler } from '@vinext/cloudflare/cache/response-store-adapter.worker';
import createResponseStoreCdnCacheAdapter from '@vinext/cloudflare/cache/response-store-cdn.runtime';
import { getCdnCacheAdapter, setCdnCacheAdapter } from 'vinext/shims/cdn-cache';
import { runWithExecutionContext } from 'vinext/shims/request-context';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import * as searchRoute from '@/app/api/v1/catalog/[version]/search/[resource]/route';
import * as modalCharacterRoute from '@/app/api/v1/catalog/modal/builtin-characters/[version]/[asset]/route';
import * as modalLinksRoute from '@/app/api/v1/catalog/modal/links/[manifest]/[asset]/route';
import {
  createMemoryWikiDatasetStore,
  listProducedWikiDatasets,
  producedWikiDatasetValues,
  putCanonicalWikiDatasetValue,
  type MemoryWikiDatasetStore,
} from '@daoyuan/data/testing/wiki-dataset-store';
import { produceBuiltinWikiDatasets, type ProducedBuiltinWikiDataset } from '@daoyuan/data/wiki-datasets';
import { resolvePublishedModalCharacterAsset } from '@/features/modal/assets/published';
import { publishedModalAssetContext } from '@/features/modal/queries/published-asset-route';
import * as rankingsRoute from '@/app/api/v1/characters/applause/rankings/route';
import * as weeklyRoute from '@/app/api/v1/characters/applause/rankings/weekly/route';
import { applauseMethodNotAllowed } from '@daoyuan/applause/server/http';
import { createWikiApplauseHandlers as createApplauseHandlers } from '@/platform/applause';
import { getWikiCatalogSearchProvider, resetWikiCatalogSearchProvider } from '@/shared/search/search-provider';
import {
  createAppRscRequestHandler,
  type AppRscRouteMatch,
  type CreateAppRscHandlerOptions,
} from '../../../../node_modules/vinext/dist/server/app-rsc-handler.js';
import { renderAppWorkerResponseStage } from '../../../../node_modules/vinext/dist/server/app-rsc-response-stage.js';
import { dispatchAppRouteHandler } from '../../../../node_modules/vinext/dist/server/app-route-handler-dispatch.js';
import type { AppRouteHandlerModule } from '../../../../node_modules/vinext/dist/server/app-route-handler-policy.js';
import {
  isAppWorkerResponseStageProps,
  type DispatchAppWorkerResponseStage,
} from '../../../../node_modules/vinext/dist/server/app-worker-stages.js';
import {
  createWorkerCacheabilityAdmissionContext,
  finalizeWorkerCacheabilityResponse,
} from '../../../../node_modules/vinext/dist/server/cacheability-request.js';

const stages = vi.hoisted(() => ({
  request: vi.fn<(request: Request, dispatch: DispatchAppWorkerResponseStage) => Promise<Response>>(),
  response: vi.fn<(request: Request, props: unknown) => Promise<Response>>(),
  rankingsGet: vi.fn(),
  weeklyGet: vi.fn(),
}));
// The Wiki reads its catalog from published Datasets; the namespace is in memory.
const datasets = vi.hoisted(() => ({ store: null as MemoryWikiDatasetStore | null }));
vi.mock('#wiki/provider/wiki-datasets', () => ({
  createWikiDatasetReadStore: () => ({
    getPointer: () => datasets.store!.getPointer(),
    getReferenced: (key: string) => datasets.store!.getReferenced(key),
    getRequested: (key: string) => datasets.store!.getRequested(key),
  }),
}));
vi.mock('vinext/server/request-stage', () => ({
  loadVinextRequestStage: async () => ({
    handleRequestStage: (
      request: Request, _environment: unknown, _context: unknown,
      dispatch: DispatchAppWorkerResponseStage,
    ) => stages.request(request, dispatch),
  }),
}));
vi.mock('vinext/server/response-stage', () => ({
  loadVinextResponseStage: async () => ({
    handleResponseStage: (request: Request, _environment: unknown, _context: unknown, props: unknown) => (
      stages.response(request, props)
    ),
  }),
}));
vi.mock('@/app/composition/applause-server', () => ({
  applauseHandlers: { rankingsGet: stages.rankingsGet, weeklyGet: stages.weeklyGet },
  applauseMethodNotAllowed: (contract: 'rankings', method: string) => applauseMethodNotAllowed(contract, method),
}));

const rankingsPath = '/api/v1/characters/applause/rankings';
let produced: readonly ProducedBuiltinWikiDataset[];
/** The search URL token of v53: its Dataset manifest revision. */
let revision: string;
let session: { searchRevision: `sha256:${string}`; token: string };
const initialTime = Date.parse('2026-07-10T12:00:00.000Z');
type Store = Parameters<typeof createVinextResponseStoreHandler>[0];
type Route = { pattern: string; routeHandler: AppRouteHandlerModule; routeSegments: string[]; isDynamic: boolean; forceDynamic: boolean };

// Keep the installed request/response stages, route execution and admission.
// Only durable storage and the applause snapshot service are local fixtures.
function fixture() {
  let now = initialTime;
  let snapshotAt = initialTime - 4_000;
  // vinext's response store and the Applause handlers judge freshness by Date.now(), with no clock seam.
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  const unused = async (): Promise<never> => { throw new Error('Unexpected operation'); };
  const services = {
    config: { environment: 'development' as const },
    rankingSnapshots: {
      readWeekly: async () => ({
        schemaVersion: APPLAUSE_SCHEMA_VERSION, asOf: new Date(snapshotAt).toISOString(), timezone: 'Asia/Shanghai' as const,
        periods: { week: getBeijingPeriods(new Date(snapshotAt)).week },
        characters: ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => ({ characterId, week: 0 })),
      }),
      readFull: async () => ({
        schemaVersion: APPLAUSE_SCHEMA_VERSION, asOf: new Date(snapshotAt).toISOString(), timezone: 'Asia/Shanghai' as const,
        periods: getBeijingPeriods(new Date(snapshotAt)),
        characters: ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => ({
          characterId, counts: { day: 0, week: 0, month: 0, year: 0, total: 0 },
        })),
      }),
    },
  };
  const applause = createApplauseHandlers({ getRankingServices: () => services, now: () => new Date(now) });
  stages.rankingsGet.mockImplementation(applause.rankingsGet);
  stages.weeklyGet.mockImplementation(applause.weeklyGet);

  const entries = new Map<string, { response: Response; expiresAt: number }>();
  const sharedPolicies: string[] = [];
  let lookups = 0;
  const store: Store = {
    fetch: async request => {
      lookups++;
      const entry = entries.get(request.url);
      return entry && entry.expiresAt > now ? entry.response.clone()
        : new Response(null, { status: 404, headers: { 'X-Workers-Response-Store': 'MISS' } });
    },
    put: async (request, response) => {
      const policy = response.headers.get('Cloudflare-CDN-Cache-Control') ?? response.headers.get('CDN-Cache-Control') ?? '';
      sharedPolicies.push(policy);
      const ttl = /(?:s-maxage|max-age)=(\d+)/u.exec(policy)?.[1];
      if (!ttl) throw new Error('Missing public response TTL');
      entries.set(request.url, { response: response.clone(), expiresAt: now + Number(ttl) * 1000 });
      return { backingStoreUpdated: true, edgePurgeAccepted: true };
    },
    refresh: unused, invalidate: unused, purge: unused, getTagExpiration: unused,
  };
  const pending: Promise<unknown>[] = [];
  const context = { waitUntil(promise: Promise<unknown>) { pending.push(promise); }, passThroughOnException() {} };
  const handler = createVinextResponseStoreHandler(store);
  const environment = {} as Parameters<typeof handler.fetch>[1];
  const route = (pattern: string, routeHandler: AppRouteHandlerModule, isDynamic = false): Route => ({
    pattern, routeHandler, isDynamic, routeSegments: pattern.split('/').filter(Boolean),
    forceDynamic: routeHandler.dynamic === 'force-dynamic',
  });
  const search = route('/api/v1/catalog/[version]/search/[resource]', searchRoute, true);
  const rankings = route(rankingsPath, rankingsRoute);
  const weekly = route(`${rankingsPath}/weekly`, weeklyRoute);
  const modalCharacter = route('/api/v1/catalog/modal/builtin-characters/[version]/[asset]', modalCharacterRoute, true);
  const modalLinks = route('/api/v1/catalog/modal/links/[manifest]/[asset]', modalLinksRoute, true);
  const options: CreateAppRscHandlerOptions<Route> = {
    basePath: '', buildId: 'public-json-cache-test',
    configHeaders: [], configRedirects: [], configRewrites: { beforeFiles: [], afterFiles: [], fallback: [] },
    clearRequestContext() {}, draftModeSecret: 'public-json-cache-test', registerCacheAdapters() {},
    i18nConfig: null, isDev: false, hasInterceptionId: () => false,
    matchRoute(pathname): AppRscRouteMatch<Route> | null {
      if (pathname === rankingsPath) return { route: rankings, params: {} };
      if (pathname === `${rankingsPath}/weekly`) return { route: weekly, params: {} };
      const character = /^\/api\/v1\/catalog\/modal\/builtin-characters\/([^/]+)\/([^/]+)$/u.exec(pathname);
      if (character) return { route: modalCharacter, params: { version: character[1]!, asset: character[2]! } };
      const links = /^\/api\/v1\/catalog\/modal\/links\/([^/]+)\/([^/]+)$/u.exec(pathname);
      if (links) return { route: modalLinks, params: { manifest: links[1]!, asset: links[2]! } };
      const match = /^\/api\/v1\/catalog\/([^/]+)\/search\/([^/]+)$/u.exec(pathname);
      return match ? { route: search, params: { version: match[1]!, resource: match[2]! } } : null;
    },
    publicFiles: new Set(), staticParamsMap: {}, trailingSlash: false,
    setNavigationContext() {}, renderNotFound: async () => new Response(null, { status: 404 }),
    renderPagesFallback: async () => null, dispatchMatchedPage: unused,
    dispatchMatchedRouteHandler: props => dispatchAppRouteHandler({
      ...props, bypassSharedCache: props.bypassInterceptionContextCache,
      clearRequestContext() {}, draftModeSecret: 'public-json-cache-test', isProduction: true,
      isrGet: unused, isrSet: unused, isrRouteKey: pathname => pathname, scheduleBackgroundRegeneration: unused,
    }),
  };
  const requestHandler = createAppRscRequestHandler(options);
  stages.request.mockImplementation((request, dispatch) => requestHandler(request, context, false, dispatch));
  stages.response.mockImplementation(async (request, props) => {
    if (!isAppWorkerResponseStageProps(props)) throw new Error('Expected a matched response stage');
    const admission = createWorkerCacheabilityAdmissionContext(context, request, undefined, undefined, true);
    return runWithExecutionContext(admission, async () => finalizeWorkerCacheabilityResponse(
      await renderAppWorkerResponseStage(options, request, admission, props), admission,
    ));
  });
  return {
    sharedPolicies,
    get lookups() { return lookups; },
    advance(milliseconds: number) { now += milliseconds; },
    renewSnapshot() { snapshotAt = now; },
    async fetch(path: string, method = 'GET', headers?: HeadersInit) {
      const response = await handler.fetch(new Request(`https://wiki.example${path}`, { method, headers }), environment, context);
      const body = await response.text();
      while (pending.length) await Promise.all(pending.splice(0));
      return { response, body };
    },
  };
}

beforeAll(async () => {
  produced = await produceBuiltinWikiDatasets({ versions: ['v53', 'v55'], sourceRevision: () => 'a'.repeat(40) });
  datasets.store = createMemoryWikiDatasetStore(producedWikiDatasetValues(produced));
  datasets.store.publish(listProducedWikiDatasets(produced));
  revision = produced.find(({ version }) => version === 'v53')!.manifestRevision;
  session = { searchRevision: catalogSearchRevisions.v53, token: revision };
}, 120_000);

let previousAdapter: ReturnType<typeof getCdnCacheAdapter>;
beforeEach(() => {
  previousAdapter = getCdnCacheAdapter();
  setCdnCacheAdapter(createResponseStoreCdnCacheAdapter({}));
});
afterEach(() => {
  setCdnCacheAdapter(previousAdapter);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('published Modal JSON response caching', () => {
  let paths: Record<'character' | 'links', string>;
  beforeAll(async () => {
    const assets = await resolvePublishedModalCharacterAsset(publishedModalAssetContext(), 'v55', '洛挽心');
    if (assets?.kind !== 'found') throw new Error('Expected the published character fixture');
    paths = { character: assets.characterAsset.pathname, links: assets.linksAsset.pathname };
  });

  it.each([
    // A character URL names no catalog: a digest the current catalog no longer projects is gone.
    { kind: 'character', invalid: [[/\.[a-f0-9]{64}\.json$/u, `.${'0'.repeat(64)}.json`, 410]] },
    { kind: 'links', invalid: [
      [/\.[a-f0-9]{64}\.json$/u, `.${'0'.repeat(64)}.json`, 404],
      [/\/[a-f0-9]{64}\//u, `/${'0'.repeat(64)}/`, 410],
    ] },
  ] as const)('reuses the published $kind bytes and rejects bad references', async ({ kind, invalid: cases }) => {
    const cache = fixture();
    const path = paths[kind];
    const first = await cache.fetch(path);
    const hit = await cache.fetch(path);
    expect(first.response.status).toBe(200);
    expect(first.response.headers.get('X-Vinext-Cache')).toBe('MISS');
    expect(hit.response.headers.get('X-Vinext-Cache')).toBe('HIT');
    expect(hit.body).toBe(first.body);
    expect(first.response.headers.get('ETag')).toMatch(/^W\/"sha256:[a-f0-9]{64}"$/u);
    expect(hit.response.headers.get('ETag')).toBe(first.response.headers.get('ETag'));

    for (const [pattern, replacement, status] of cases) {
      const response = (await cache.fetch(path.replace(pattern, replacement))).response;
      expect(response.status).toBe(status);
      expect(response.headers.get('Cache-Control')).toContain('no-store');
      expect(response.headers.get('X-Vinext-Cache')).toBe('BYPASS');
    }
  });
});

describe('public Wiki JSON response caching', () => {
  it.each(['manifest', 'characters.orama'])('shares immutable %s resources and leaves unavailable locators uncached', async resource => {
    const cache = fixture();
    const path = `/api/v1/catalog/v53/search/${resource}.${revision}.json`;
    const first = await cache.fetch(path);
    const hit = await cache.fetch(path);
    expect(first.response.status).toBe(200);
    expect(first.response.headers.get('X-Vinext-Cache')).toBe('MISS');
    expect(hit.response.headers.get('X-Vinext-Cache')).toBe('HIT');
    expect(hit.body).toBe(first.body);
    expect(hit.response.headers.get('ETag')).toBe(first.response.headers.get('ETag'));
    expect(hit.response.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable, no-transform');
    expect(cache.sharedPolicies).toEqual(['public, max-age=31536000, immutable, no-transform']);
    for (const [locator, status] of [[`${resource}.${'0'.repeat(64)}.json`, 410], ['manifest.latest.json', 404]] as const) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const unavailable = await cache.fetch(`/api/v1/catalog/v53/search/${locator}`);
        expect(unavailable.response.status).toBe(status);
        expect(unavailable.response.headers.get('X-Vinext-Cache')).toBe('BYPASS');
        expect(unavailable.response.headers.get('Cache-Control')).toContain('no-store');
      }
    }
  });

  it.each(['same', 'timestamp-only'])('reuses the index from a browser with cookies on a %s Dataset revision', async (change) => {
    const index = await generatedCatalogSource.loadDatasetIndex('v53');
    const identity = { sourceVersion: 'v53', scope: 'characters' } as const;
    const expectedKeys = index.characters.map(({ id }) => `character:${id}`);
    const cache = fixture();
    const store = datasets.store!;
    const dataset = wikiDatasetManifestCodec.decodeJson(store.values.get(wikiDatasetKeys.dataset(revision))!).data;
    const artifact = dataset.search.find(({ scope, kind }) => scope === 'characters' && kind === 'orama')!;
    const path = `/api/v1/catalog/v53/search/characters.orama.sha256:${artifact.resource}.json`;
    const cookie = 'daoyuan.locale=zh; session=browser-session';
    const credentialed = await cache.fetch(path, 'GET', { Cookie: cookie });
    expect(credentialed.response.headers.get('X-Vinext-Cache')).toBe('BYPASS');
    expect(cache.sharedPolicies).toEqual([]);

    const downloads: { cookie: string | null; cacheStatus: string | null }[] = [];
    // Model the browser's cookie jar at the network boundary. The real browser
    // reader determines whether these public fetches carry credentials.
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(new URL(String(input), 'https://wiki.example'), init);
      if (request.credentials !== 'omit') request.headers.set('Cookie', cookie);
      const resourcePath = new URL(request.url).pathname;
      const { response, body } = await cache.fetch(resourcePath, request.method, request.headers);
      downloads.push({ cookie: request.headers.get('Cookie'), cacheStatus: response.headers.get('X-Vinext-Cache') });
      return new Response(body, { status: response.status, headers: response.headers });
    });
    const replacement = { ...session };
    try {
      const first = await getWikiCatalogSearchProvider(identity, session, expectedKeys).search('林若悠', new AbortController().signal);
      expect(first).toMatchObject({ status: 'success', provider: 'orama' });
      expect(downloads.length).toBeGreaterThan(0);
      expect(downloads.every(download => download.cookie === null && download.cacheStatus === 'MISS')).toBe(true);
      const warmCredentialed = await cache.fetch(path, 'GET', { Cookie: cookie });
      expect(warmCredentialed.response.headers.get('X-Vinext-Cache')).toBe('HIT');
      expect(warmCredentialed.body).toBe(credentialed.body);

      // A source timestamp changes the Dataset and manifest bytes but leaves the index intact.
      if (change === 'timestamp-only') {
        const ref = dataset.resources.find(({ name }) => name === 'search-manifest')!;
        const manifest = catalogSearchManifestCodec.decodeJson(store.values.get(wikiDatasetKeys.resource(ref.resource))!);
        ref.resource = putCanonicalWikiDatasetValue(store, wikiDatasetKeys.resource, catalogSearchManifestCodec.encode({
          ...manifest.data, generatedAt: '2000-01-01T00:00:00.000Z',
        }));
        replacement.token = putCanonicalWikiDatasetValue(store, wikiDatasetKeys.dataset, wikiDatasetManifestCodec.encode(dataset));
      }
      resetWikiCatalogSearchProvider(identity, session);
      downloads.length = 0;
      const result = await getWikiCatalogSearchProvider(identity, replacement, expectedKeys).search('林若悠', new AbortController().signal);
      expect(result).toEqual(first);
      expect(downloads).toEqual([
        { cookie: null, cacheStatus: change === 'same' ? 'HIT' : 'MISS' },
        { cookie: null, cacheStatus: 'HIT' },
      ]);
    } finally {
      resetWikiCatalogSearchProvider(identity, replacement);
    }
  });

  it.each(['GET', 'HEAD'])('keeps a complete search artifact after an authored %s validator returns 304', async method => {
    const cache = fixture();
    const path = `/api/v1/catalog/v53/search/characters.orama.${revision}.json`;
    const first = await cache.fetch(path);
    const hit = await cache.fetch(path);
    expect(hit.response.headers.get('X-Vinext-Cache')).toBe('HIT');
    const etag = hit.response.headers.get('ETag')!;
    const validated = await cache.fetch(path, method, { 'If-None-Match': `W/${etag}`, 'Cache-Control': 'max-age=0' });
    expect(validated.response.status).toBe(304);
    expect(validated.response.headers.get('ETag')).toBe(etag);
    expect(validated.body).toBe('');
    expect(cache.sharedPolicies).toHaveLength(1);

    const after = await cache.fetch(path);
    expect(after.response.status).toBe(200);
    expect(after.response.headers.get('X-Vinext-Cache')).toBe('HIT');
    expect(after.body).toBe(first.body);
  });

  it('does not admit a cold search 304 as a complete representation', async () => {
    const cache = fixture();
    const path = `/api/v1/catalog/v53/search/characters.orama.${revision}.json`;
    const validated = await cache.fetch(path, 'GET', { 'If-None-Match': '*' });
    expect(validated.response.status).toBe(304);
    expect(validated.body).toBe('');
    expect(cache.sharedPolicies).toEqual([]);

    const first = await cache.fetch(path);
    expect(first.response.status).toBe(200);
    expect(first.response.headers.get('X-Vinext-Cache')).toBe('MISS');
    expect(first.body.length).toBeGreaterThan(0);
    const hit = await cache.fetch(path);
    expect(hit.response.headers.get('X-Vinext-Cache')).toBe('HIT');
    expect(hit.body).toBe(first.body);
  });

  it.each([rankingsPath, `${rankingsPath}/weekly`])('bypasses the Response Store for %s and validates the snapshot directly', async path => {
    const cache = fixture();
    const first = await cache.fetch(path);
    expect(first.response.status).toBe(200);
    expect(first.response.headers.get('X-Vinext-Cache')).toBe('BYPASS');
    expect(first.response.headers.get(APPLAUSE_ORIGIN_AGE_HEADER)).toBe('4');
    const etag = first.response.headers.get('ETag')!;
    cache.advance(60_000);
    const validated = await cache.fetch(path, 'GET', { 'If-None-Match': `W/${etag}` });
    expect(validated.response.status).toBe(304);
    expect(validated.response.headers.get(APPLAUSE_ORIGIN_AGE_HEADER)).toBe('64');
    expect(validated.body).toBe('');
    cache.renewSnapshot();
    const refreshed = await cache.fetch(path, 'GET', { 'If-None-Match': etag });
    expect(refreshed.response.status).toBe(200);
    expect(refreshed.body).not.toBe(first.body);
    const head = await cache.fetch(path, 'HEAD');
    expect(head.response.headers.get('ETag')).toBe(refreshed.response.headers.get('ETag'));
    expect(head.body).toBe('');
    expect(cache.lookups).toBe(0);
    expect(cache.sharedPolicies).toEqual([]);
    const rejected = await cache.fetch(`${path}?unexpected=1`);
    expect(rejected.response.status).toBe(400);
    expect(rejected.response.headers.get('X-Vinext-Cache')).toBe('BYPASS');
    expect(rejected.response.headers.get('Cache-Control')).toContain('no-store');
  });
});
