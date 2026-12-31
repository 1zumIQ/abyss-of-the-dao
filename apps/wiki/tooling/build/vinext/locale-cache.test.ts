// @vitest-environment node

import {
  createVinextResponseStoreHandler,
  createVinextResponseStoreOptions,
} from '@vinext/cloudflare/cache/response-store-adapter.worker';
import createResponseStoreCdnCacheAdapter from '@vinext/cloudflare/cache/response-store-cdn.runtime';
import { WorkersResponseStoreCacheHandler } from '@vinext/cloudflare/cache/response-store-data.runtime';
import { getDataCacheHandler, setDataCacheHandler } from 'vinext/shims/cache';
import { getCdnCacheAdapter, setCdnCacheAdapter } from 'vinext/shims/cdn-cache';
import {
  consumeDynamicUsage,
  headers,
  headersContextFromRequest,
  runWithHeadersContext,
} from 'vinext/shims/headers';
import { runWithExecutionContext } from 'vinext/shims/request-context';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { config, proxy } from '@/proxy';
import { revalidateWeeklyApplausePages } from '@/platform/applause/cron-revalidate';
import { applyAppMiddleware } from '../../../node_modules/vinext/dist/server/app-middleware.js';
import { createAppRscRequestHandler } from '../../../node_modules/vinext/dist/server/app-rsc-handler.js';
import { createRscRequestUrl } from '../../../node_modules/vinext/dist/server/app-rsc-cache-busting.js';
import { finalizeAppPageCacheabilityEvaluationResponse } from '../../../node_modules/vinext/dist/server/app-page-cache-finalizer.js';
import {
  buildAppPageHtmlResponse,
  buildAppPageRscResponse,
  resolveAppPageHtmlResponsePolicy,
  resolveAppPageRscResponsePolicy,
} from '../../../node_modules/vinext/dist/server/app-page-response.js';
import {
  isAppWorkerResponseStageProps,
  type DispatchAppWorkerResponseStage,
} from '../../../node_modules/vinext/dist/server/app-worker-stages.js';
import {
  createWorkerCacheabilityAdmissionContext,
  finalizeWorkerCacheabilityResponse,
} from '../../../node_modules/vinext/dist/server/cacheability-request.js';
import { buildAppPageTags } from '../../../node_modules/vinext/dist/server/implicit-tags.js';
import { beginRouteCacheability } from '../../../node_modules/vinext/dist/shims/cacheability-classification.js';

const stages = vi.hoisted(() => ({
  request: vi.fn<(request: Request, dispatch: DispatchAppWorkerResponseStage) => Promise<Response>>(),
  response: vi.fn<(request: Request, props: unknown) => Promise<Response>>(),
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
vi.mock('next/cache', () => import('vinext/shims/cache'));

type Store = Parameters<typeof createVinextResponseStoreHandler>[0];
type Revalidator = NonNullable<NonNullable<Parameters<Store['put']>[2]>['revalidator']>;
type Representation = 'html' | 'rsc' | 'rsc-prefetch' | 'rsc-loading-shell';
const privatePath = '/legal/privacy';
const rankingsPath = '/applause/rankings';
const accepted = { backingStoreUpdated: true, edgePurgeAccepted: true };

// Keep routing, middleware, cache admission, keying and replay in the installed
// runtime. Only the final page body and remote storage are fixture boundaries.
function fixture() {
  const entries = new Map<string, { response: Response; revalidator?: Revalidator }>();
  const pending: Promise<unknown>[] = [];
  const context = { waitUntil(promise: Promise<unknown>) { pending.push(promise); }, passThroughOnException() {} };
  const unused = async (): Promise<never> => { throw new Error('Unexpected storage operation'); };
  const store: Store = {
    fetch: async request => entries.get(request.url)?.response.clone()
      ?? new Response(null, { status: 404, headers: { 'X-Workers-Response-Store': 'MISS' } }),
    put: async (request, response, options) => {
      entries.set(request.url, { response: response.clone(), revalidator: options?.revalidator });
      return accepted;
    },
    purge: async ({ tags = [] }) => {
      for (const [key, entry] of entries) {
        if (entry.response.headers.get('Cache-Tag')?.split(',').some(tag => tags.includes(tag))) entries.delete(key);
      }
      return accepted;
    },
    refresh: unused, invalidate: unused, getTagExpiration: unused,
  };
  setDataCacheHandler(new WorkersResponseStoreCacheHandler(store));
  const handler = createVinextResponseStoreHandler(store);
  const environment = {} as Parameters<typeof handler.fetch>[1];
  const publicRoute = {
    isDynamic: true, pattern: '/[locale]/v53', page: {},
    canUseCanonicalLoadingShell: true,
    routeSegments: ['[locale]', '(route-modal)', '[version]', '(gallery)'],
  };
  const privateRoute = {
    isDynamic: true, pattern: '/[locale]/legal/privacy', page: {},
    routeSegments: ['[locale]', 'legal', 'privacy'],
  };
  const rankingsRoute = {
    isDynamic: true, pattern: '/[locale]/applause/rankings', page: {},
    routeSegments: ['[locale]', '(route-modal)', 'applause', 'rankings'],
  };
  const characterRoute = {
    ...publicRoute,
    pattern: '/[locale]/v53/characters/hero',
    routeSegments: ['[locale]', 'v53', 'characters', 'hero'],
  };
  const requestHandler = createAppRscRequestHandler({
    basePath: '', buildId: 'locale-cache-test',
    configHeaders: [], configRedirects: [], configRewrites: { beforeFiles: [], afterFiles: [], fallback: [] },
    clearRequestContext() {}, draftModeSecret: 'locale-cache-test', registerCacheAdapters() {},
    i18nConfig: null, isDev: false, hasInterceptionId: () => false,
    matchRoute(pathname) {
      const character = /^\/(en|zh)\/v53\/characters\/hero$/u.exec(pathname);
      if (character) return { route: characterRoute, params: { locale: character[1]! } };
      const match = /^\/(en|zh)(\/v53|\/legal\/privacy|\/applause\/rankings)$/u.exec(pathname);
      return match ? {
        route: match[2] === privatePath ? privateRoute : match[2] === rankingsPath ? rankingsRoute : publicRoute,
        params: { locale: match[1]! },
      } : null;
    },
    matchInterceptRoute(targetPathname, sourcePathname) {
      const source = /^\/(?:(en|zh)\/)?v53$/u.exec(sourcePathname);
      return source && targetPathname.endsWith('/characters/hero') ? {
        route: publicRoute,
        params: { locale: source[1] ?? 'en' },
        interceptionSourceIsConcrete: true,
      } : null;
    },
    publicFiles: new Set(), staticParamsMap: {}, trailingSlash: false,
    setNavigationContext() {}, renderNotFound: async () => new Response(null, { status: 404 }),
    renderPagesFallback: async () => null,
    dispatchMatchedRouteHandler: unused,
    dispatchMatchedPage: unused,
    runMiddleware: options => applyAppMiddleware({ ...options, isProxy: true, module: { config, proxy } }),
  });
  stages.request.mockImplementation((request, dispatch) => requestHandler(request, context, false, dispatch));
  stages.response.mockImplementation(async (request, props) => {
    if (!isAppWorkerResponseStageProps(props) || props.kind !== 'app-page') {
      throw new Error('Expected a matched page response');
    }
    const admission = createWorkerCacheabilityAdmissionContext(context, request, undefined, undefined, true);
    return runWithExecutionContext(admission, () => runWithHeadersContext(
      headersContextFromRequest(request),
      async () => {
        beginRouteCacheability('app-page', props.routePattern);
        const isPrivate = props.canonicalPathname === privatePath;
        const route = isPrivate ? privateRoute : props.canonicalPathname === rankingsPath ? rankingsRoute : publicRoute;
        const session = isPrivate ? (await headers()).get('cookie') ?? 'anonymous' : '';
        const content = `${props.params.locale}:${session || 'public'}`;
        const body = new Response(props.renderMode === 'prefetch-loading-shell' ? `${content}:shell` : content).body!;
        const policyOptions = {
          isDraftMode: false, isDynamicError: false, isForceDynamic: false, isForceStatic: false,
          isProduction: true, isStaticEligible: true, revalidateSeconds: 300,
        };
        const middlewareContext = { headers: null, status: null };
        const response = props.isRscRequest
          ? buildAppPageRscResponse(body, {
              middlewareContext,
              policy: resolveAppPageRscResponsePolicy({ ...policyOptions, dynamicUsedDuringBuild: false }),
            })
          : buildAppPageHtmlResponse(body, {
              middlewareContext,
              policy: resolveAppPageHtmlResponsePolicy({
                ...policyOptions, dynamicUsedDuringRender: false, hasScriptNonce: false,
              }),
            });
        const evaluated = finalizeAppPageCacheabilityEvaluationResponse(response, {
          consumeDynamicUsage,
          isStaticEligible: true,
          consumeRenderObservationState: () => ({ dynamicFetches: [], requestApis: isPrivate ? ['headers'] : [] }),
          getPageTags: () => buildAppPageTags(
            props.cleanPathname, [], route.routeSegments,
          ),
          revalidateSeconds: 300,
        });
        return finalizeWorkerCacheabilityResponse(evaluated, admission);
      },
    ));
  });

  async function fetchPage(representation: Representation, requestHeaders: HeadersInit, pathname = '/v53') {
    const requestHeadersWithRepresentation = new Headers(requestHeaders);
    requestHeadersWithRepresentation.set('Accept', representation === 'html' ? 'text/html' : 'text/x-component');
    if (representation !== 'html') requestHeadersWithRepresentation.set('RSC', '1');
    if (representation === 'rsc-prefetch' || representation === 'rsc-loading-shell') {
      requestHeadersWithRepresentation.set('Next-Router-Prefetch', '1');
      requestHeadersWithRepresentation.set('Next-Router-Segment-Prefetch', '1');
      requestHeadersWithRepresentation.set('Next-Router-State-Tree', encodeURIComponent(JSON.stringify(['v53', {}])));
      requestHeadersWithRepresentation.set('Next-Url', '/v53');
      requestHeadersWithRepresentation.set('X-Vinext-RSC-State-Fingerprint', 'visible-route-state');
      requestHeadersWithRepresentation.set('X-Vinext-Mounted-Layouts', 'visible-layouts');
    }
    if (representation === 'rsc-loading-shell') {
      requestHeadersWithRepresentation.set('X-Vinext-Rsc-Render-Mode', 'prefetch-loading-shell');
    }
    const path = representation !== 'html'
      ? await createRscRequestUrl(pathname, requestHeadersWithRepresentation)
      : pathname;
    const response = await handler.fetch(new Request(new URL(path, 'https://wiki.example'), {
      headers: requestHeadersWithRepresentation,
    }), environment, context);
    const body = await response.text();
    while (pending.length) await Promise.all(pending.splice(0));
    return { response, body };
  }

  return {
    entries, fetchPage,
    async revalidate() {
      runWithExecutionContext(context, revalidateWeeklyApplausePages);
      while (pending.length) await Promise.all(pending.splice(0));
    },
    async replay() {
      const regenerate = createVinextResponseStoreOptions().regenerate;
      if (!regenerate) throw new Error('Response Store regeneration is required');
      return Promise.all([...entries.entries()].map(async ([key, entry]) => {
        if (!entry.revalidator) throw new Error('Stored response has no replay metadata');
        const response = await regenerate({
          ...entry.revalidator, request: new Request(key), reason: 'manual',
        }, { env: environment, ctx: context });
        return response.text();
      }));
    },
  };
}

let previousAdapter: ReturnType<typeof getCdnCacheAdapter>;
let previousDataHandler: ReturnType<typeof getDataCacheHandler>;
beforeEach(() => {
  previousAdapter = getCdnCacheAdapter();
  previousDataHandler = getDataCacheHandler();
  setCdnCacheAdapter(createResponseStoreCdnCacheAdapter({}));
  stages.request.mockReset();
  stages.response.mockReset();
});
afterEach(() => {
  setCdnCacheAdapter(previousAdapter);
  setDataCacheHandler(previousDataHandler);
});

describe('hidden locale rewrite response caching', () => {
  it('accepts a rewritten modal source, whose RSC never varies by the Accept its page negotiates by', async () => {
    const { fetchPage } = fixture();
    const { response, body } = await fetchPage('rsc', {
      Cookie: 'daoyuan.locale=en',
      'X-Vinext-Interception-Context': '/v53',
    }, '/v53/characters/hero');

    expect(response.status).toBe(200);
    expect(body).toBe('en:public');
    expect(response.headers.get('Vary')).not.toMatch(/(?:^|,)\s*accept\s*(?:,|$)/iu);
  });

  it.each([undefined, 'invalid_locale'])('caches anonymous requests with language header %s', async language => {
    const { fetchPage } = fixture();
    const requestHeaders = new Headers();
    if (language !== undefined) requestHeaders.set('Accept-Language', language);

    const first = await fetchPage('html', requestHeaders);
    const second = await fetchPage('html', requestHeaders);

    expect(first.body).toBe('en:public');
    expect(second.body).toBe(first.body);
    expect(first.response.headers.get('X-Vinext-Cache')).toBe('MISS');
    expect(second.response.headers.get('X-Vinext-Cache')).toBe('HIT');
    for (const { response } of [first, second]) {
      expect(response.headers.get('Set-Cookie')).toBeNull();
      expect(response.headers.get('Location')).toBeNull();
    }
  });

  it.each(['html', 'rsc', 'rsc-prefetch'] as const)('isolates %s variants and replays each resolved locale', async representation => {
    const { fetchPage, replay } = fixture();
    const english = await fetchPage(representation, { 'Accept-Language': 'en' });
    const chinese = await fetchPage(representation, { Cookie: 'daoyuan.locale=zh', 'Accept-Language': 'en' });
    expect(english.body).toBe('en:public');
    expect(chinese.body).toBe('zh:public');
    expect(english.response.headers.get('X-Vinext-Cache')).toBe('MISS');
    expect(chinese.response.headers.get('X-Vinext-Cache')).toBe('MISS');
    expect(chinese.response.headers.get('Vary')).toMatch(/cookie/iu);
    expect(chinese.response.headers.get('Vary')).toMatch(/accept-language/iu);

    for (const locale of ['en', 'zh']) {
      const hit = await fetchPage(representation, { Cookie: `daoyuan.locale=${locale}` });
      expect(hit.body).toBe(`${locale}:public`);
      expect(hit.response.headers.get('X-Vinext-Cache')).toBe('HIT');
      expect(hit.response.headers.get('Location')).toBeNull();
      if (representation === 'rsc-prefetch') {
        const navigation = await fetchPage('rsc', { Cookie: `daoyuan.locale=${locale}` });
        expect(navigation.response.headers.get('X-Vinext-Cache')).toBe('HIT');
        expect(navigation.body).toBe(`${locale}:public`);
      }
    }
    expect(new Set(await replay())).toEqual(new Set(['en:public', 'zh:public']));
  });

  it('shares rewritten loading shells with a route loading boundary', async () => {
    const { fetchPage, replay } = fixture();
    for (const locale of ['en', 'zh']) {
      const requestHeaders = { Cookie: `daoyuan.locale=${locale}` };
      const shell = await fetchPage('rsc-loading-shell', requestHeaders);
      expect(shell.response.headers.get('X-Vinext-Cache')).toBe('MISS');
      expect(shell.body).toBe(`${locale}:public:shell`);
      const hit = await fetchPage('rsc-loading-shell', requestHeaders);
      expect(hit.response.headers.get('X-Vinext-Cache')).toBe('HIT');
      expect(hit.body).toBe(shell.body);

      const navigation = await fetchPage('rsc', requestHeaders);
      expect(navigation.response.headers.get('X-Vinext-Cache')).toBe('MISS');
      expect(navigation.body).toBe(`${locale}:public`);
      expect((await fetchPage('rsc', requestHeaders)).response.headers.get('X-Vinext-Cache')).toBe('HIT');
    }
    expect(new Set(await replay())).toEqual(new Set([
      'en:public:shell', 'zh:public:shell', 'en:public', 'zh:public',
    ]));
  });

  it.each(['html', 'rsc', 'rsc-loading-shell'] as const)('retains session cookies and rejects private %s from storage', async representation => {
    const { fetchPage, entries } = fixture();
    const firstCookie = 'daoyuan.locale=zh; __Host-daoyuan-session=first';
    const secondCookie = 'daoyuan.locale=zh; __Host-daoyuan-session=second';
    const first = await fetchPage(representation, { Cookie: firstCookie }, privatePath);
    const second = await fetchPage(representation, { Cookie: secondCookie }, privatePath);
    const suffix = representation === 'rsc-loading-shell' ? ':shell' : '';
    expect(first.body).toBe(`zh:${firstCookie}${suffix}`);
    expect(second.body).toBe(`zh:${secondCookie}${suffix}`);
    for (const { response } of [first, second]) {
      expect(response.headers.get('Cache-Control')).toMatch(/no-store|private/u);
      expect(response.headers.get('X-Vinext-Cache')).toBe('BYPASS');
    }
    expect(entries.size).toBe(0);
  });

  it('invalidates both locales of the Gallery and rankings while preserving unrelated entries', async () => {
    const { fetchPage, entries, revalidate } = fixture();
    for (const pathname of ['/v53', rankingsPath]) {
      for (const locale of ['en', 'zh']) {
        await fetchPage('html', { Cookie: `daoyuan.locale=${locale}` }, pathname);
        expect((await fetchPage('html', { Cookie: `daoyuan.locale=${locale}` }, pathname))
          .response.headers.get('X-Vinext-Cache')).toBe('HIT');
      }
    }
    entries.set('unrelated', { response: new Response('unrelated', { headers: { 'Cache-Tag': 'unrelated' } }) });
    await revalidate();
    expect([...entries.keys()]).toEqual(['unrelated']);
    for (const pathname of ['/v53', rankingsPath]) {
      for (const locale of ['en', 'zh']) {
        expect((await fetchPage('html', { Cookie: `daoyuan.locale=${locale}` }, pathname))
          .response.headers.get('X-Vinext-Cache')).toBe('MISS');
      }
    }
  });
});
