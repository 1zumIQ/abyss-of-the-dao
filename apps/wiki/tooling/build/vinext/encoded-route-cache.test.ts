// @vitest-environment node

import { createVinextResponseStoreHandler } from '@vinext/cloudflare/cache/response-store-adapter.worker';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { dispatchAppRouteHandler } from '../../../node_modules/vinext/dist/server/app-route-handler-dispatch.js';
import { createAppRscRequestHandler } from '../../../node_modules/vinext/dist/server/app-rsc-handler.js';
import { renderAppWorkerResponseStage } from '../../../node_modules/vinext/dist/server/app-rsc-response-stage.js';
import { createAppRscRouteMatcher } from '../../../node_modules/vinext/dist/server/app-rsc-route-matching.js';
import type { NextRequest } from '../../../node_modules/vinext/dist/shims/server.js';
import type {
  AppWorkerResponseStageProps,
  DispatchAppWorkerResponseStage,
} from '../../../node_modules/vinext/dist/server/app-worker-stages.js';
import type { ISRCacheEntry } from '../../../node_modules/vinext/dist/server/isr-cache.js';

const stages = vi.hoisted(() => ({
  request: vi.fn<(request: Request, dispatch: DispatchAppWorkerResponseStage) => Promise<Response>>(),
  response: vi.fn<(request: Request, props: AppWorkerResponseStageProps) => Promise<Response>>(),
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
    handleResponseStage: (
      request: Request, _environment: unknown, _context: unknown, props: AppWorkerResponseStageProps,
    ) => stages.response(request, props),
  }),
}));

const packagePath = '/workshop/api/registry/packages/';
const publicPolicy = 'public, max-age=60';
type Store = Parameters<typeof createVinextResponseStoreHandler>[0];

// Use installed routing, both rendering stages, route dispatch and cache keying.
// Only response bodies and the remote response/ISR storage are fixture boundaries.
function fixture({ policy = publicPolicy, revalidate }: { policy?: string; revalidate?: number } = {}) {
  const entries = new Map<string, Response>();
  const isrEntries = new Map<string, ISRCacheEntry>();
  const pending: Promise<unknown>[] = [];
  const context = {
    waitUntil(promise: Promise<unknown>) { pending.push(promise); },
    passThroughOnException() {},
  };
  const unused = async (): Promise<never> => { throw new Error('Unexpected storage operation'); };
  const store: Store = {
    fetch: async request => entries.get(request.url)?.clone()
      ?? new Response(null, { status: 404, headers: { 'X-Workers-Response-Store': 'MISS' } }),
    put: async (request, response) => {
      entries.set(request.url, response.clone());
      return { backingStoreUpdated: true, edgePurgeAccepted: true };
    },
    refresh: unused, invalidate: unused, purge: unused, getTagExpiration: unused,
  };
  const routes = ['', '/releases', '/releases/:version/entries', '/featured'].map(suffix => ({
    isDynamic: suffix !== '/featured',
    pattern: `/workshop/api/registry/packages${suffix === '/featured' ? suffix : `/:packageId${suffix}`}`,
    patternParts: `workshop/api/registry/packages${suffix === '/featured' ? suffix : `/:packageId${suffix}`}`.split('/'),
    routeSegments: ['workshop', 'api', 'registry', 'packages', '[packageId]', ...suffix.split('/').filter(Boolean)],
    routeHandler: { revalidate, GET: async () => new Response(null) },
  }));
  const matcher = createAppRscRouteMatcher(routes);
  const options = {
    ...matcher,
    basePath: '', buildId: 'encoded-route-cache-test',
    configHeaders: [], configRedirects: [],
    configRewrites: {
      beforeFiles: [{ source: '/workshop/alias/:packageId', destination: '/workshop/api/registry/packages/:packageId' }],
      afterFiles: [], fallback: [],
    },
    clearRequestContext() {}, draftModeSecret: 'encoded-route-cache-test', registerCacheAdapters() {},
    i18nConfig: null, isDev: false,
    publicFiles: new Set<string>(), staticParamsMap: {}, trailingSlash: false,
    setNavigationContext() {}, renderNotFound: async () => new Response(null, { status: 404 }),
    renderPagesFallback: async () => null,
    dispatchMatchedPage: unused,
    dispatchMatchedRouteHandler: async (matched: Parameters<Parameters<typeof createAppRscRequestHandler>[0]['dispatchMatchedRouteHandler']>[0]) => {
      const routeHandler = {
        revalidate,
        GET: async (request: NextRequest, { params }: { params: Record<string, string | string[]> | null }) => Response.json({
          url: revalidate === undefined ? matched.request.url : request.nextUrl.pathname,
          params: await params,
        }, { headers: { 'Cache-Control': policy } }),
      };
      return dispatchAppRouteHandler({
        ...matched,
        basePath: '',
        bypassSharedCache: matched.bypassInterceptionContextCache,
        cleanPathname: matched.cachePathname,
        clearRequestContext() {}, draftModeSecret: 'encoded-route-cache-test',
        isDevelopment: false, isProduction: true,
        route: { ...matched.route, routeHandler, routeSegments: [...matched.route.routeSegments] },
        isrRouteKey: pathname => pathname,
        isrGet: async key => isrEntries.get(key) ?? null,
        isrSet: async (key, value, { cacheControl }) => {
          isrEntries.set(key, { isStale: false, value: { value, cacheControl, lastModified: Date.now() } });
        },
        scheduleBackgroundRegeneration: unused,
      });
    },
  };
  const requestHandler = createAppRscRequestHandler(options);
  stages.request.mockImplementation((request, dispatch) => requestHandler(request, context, false, dispatch));
  stages.response.mockImplementation((request, props) => renderAppWorkerResponseStage(options, request, context, props));
  const handler = createVinextResponseStoreHandler(store);
  const environment = {} as Parameters<typeof handler.fetch>[1];

  async function fetch(path: string, headers?: HeadersInit) {
    const response = await handler.fetch(new Request(new URL(path, 'https://workshop.example'), { headers }), environment, context);
    const body = await response.text();
    while (pending.length) await Promise.all(pending.splice(0));
    return { response, body };
  }

  return { fetch, entries, isrEntries };
}

beforeEach(() => {
  stages.request.mockReset();
  stages.response.mockReset();
});

describe('encoded public Route Handler response caching', () => {
  it.each(['mod', 'dlc'])('caches %s package reads without changing decoded params or the visible URL', async kind => {
    const { fetch } = fixture();
    for (const suffix of ['', '/releases', '/releases/1/entries']) {
      const path = `${packagePath}${kind}%3Afixture${suffix}`;
      const first = await fetch(path);
      expect(first.response.status).toBe(200);
      expect(first.response.headers.get('X-Vinext-Cache')).toBe('MISS');
      expect(JSON.parse(first.body)).toEqual({
        url: `https://workshop.example${path}`,
        params: { packageId: `${kind}:fixture`, ...(suffix === '/releases/1/entries' ? { version: '1' } : {}) },
      });
      const second = await fetch(path);
      expect(second.response.headers.get('X-Vinext-Cache')).toBe('HIT');
      expect(second.body).toBe(first.body);
    }
  });

  it('isolates literal, encoded, percent-case and query URL variants', async () => {
    const { fetch } = fixture();
    const paths = ['mod:fixture', 'mod%3Afixture', 'mod%3afixture', 'mod%3Afixture?page=1', 'mod%3Afixture?page=2'];
    for (const tail of paths) {
      const path = `${packagePath}${tail}`;
      const first = await fetch(path);
      expect(first.response.headers.get('X-Vinext-Cache')).toBe('MISS');
      expect(JSON.parse(first.body).url).toBe(`https://workshop.example${path}`);
      const second = await fetch(path);
      expect(second.response.headers.get('X-Vinext-Cache')).toBe('HIT');
      expect(second.body).toBe(first.body);
    }
  });

  it('also isolates encoded URL variants in the route ISR cache', async () => {
    const { fetch, entries, isrEntries } = fixture({ revalidate: 60 });
    for (const tail of ['mod:fixture', 'mod%3Afixture', 'mod%3afixture']) {
      const path = `${packagePath}${tail}`;
      expect(JSON.parse((await fetch(path)).body).url).toBe(path);
    }
    expect(isrEntries.size).toBe(3);
    entries.clear();
    for (const tail of ['mod:fixture', 'mod%3Afixture', 'mod%3afixture']) {
      const path = `${packagePath}${tail}`;
      expect(JSON.parse((await fetch(path)).body).url).toBe(path);
    }
  });

  it.each([
    { path: `${packagePath}%66eatured`, packageId: 'featured' },
    { path: `${packagePath}mod%253Afixture`, packageId: 'mod%3Afixture' },
    { path: '/workshop/alias/mod%3Afixture', packageId: 'mod:fixture' },
  ])('bypasses storage when routing identity diverges for $path', async ({ path, packageId }) => {
    const { fetch, entries } = fixture();
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await fetch(path);
      expect(result.response.status).toBe(200);
      expect(result.response.headers.get('X-Vinext-Cache')).toBe('BYPASS');
      expect(JSON.parse(result.body).params.packageId).toBe(packageId);
    }
    expect(entries.size).toBe(0);
  });

  it.each(['mod%', 'mod%GGfixture', 'mod%E0%A4fixture'])('rejects malformed encoding in %s', async tail => {
    const { fetch, entries } = fixture();
    expect((await fetch(`${packagePath}${tail}`)).response.status).toBe(400);
    expect(entries.size).toBe(0);
  });

  it.each(['private, max-age=60', 'no-store'])('retains the %s response veto', async policy => {
    const { fetch, entries } = fixture({ policy });
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await fetch(`${packagePath}mod%3Afixture`);
      expect(result.response.headers.get('X-Vinext-Cache')).toBe('BYPASS');
      expect(result.response.headers.get('Cache-Control')).toBe(policy);
    }
    expect(entries.size).toBe(0);
  });

  it.each(['If-None-Match', 'Range'])('bypasses a cached encoded response for %s', async header => {
    const { fetch } = fixture();
    const path = `${packagePath}mod%3Afixture`;
    await fetch(path);
    expect((await fetch(path, { [header]: 'condition' })).response.headers.get('X-Vinext-Cache')).toBe('BYPASS');
    expect((await fetch(path)).response.headers.get('X-Vinext-Cache')).toBe('HIT');
  });
});
