// @vitest-environment node

import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createVinextResponseStoreHandler } from '@vinext/cloudflare/cache/response-store-adapter.worker';
import createResponseStoreCdnCacheAdapter from '@vinext/cloudflare/cache/response-store-cdn.runtime';
import { getCdnCacheAdapter, setCdnCacheAdapter } from 'vinext/shims/cdn-cache';
import { consumeDynamicUsage } from 'vinext/shims/headers';
import { runWithExecutionContext } from 'vinext/shims/request-context';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createWorkshopAccessProxy } from '@/platform/access/proxy';
import * as configurationsPage from '@/app/workshop/[locale]/(site)/(consumer)/configurations/page';
import * as directoryPage from '@/app/workshop/[locale]/(site)/(consumer)/(registry)/page';
import { applyAppMiddleware } from '../../../../../../node_modules/vinext/dist/server/app-middleware.js';
import { createRscRequestHeaders, createRscRequestUrl } from '../../../../../../node_modules/vinext/dist/server/app-rsc-cache-busting.js';
import { createAppRscRequestHandler } from '../../../../../../node_modules/vinext/dist/server/app-rsc-handler.js';
import { finalizeAppPageCacheabilityEvaluationResponse } from '../../../../../../node_modules/vinext/dist/server/app-page-cache-finalizer.js';
import { buildAppPageRscResponse, resolveAppPageRscResponsePolicy } from '../../../../../../node_modules/vinext/dist/server/app-page-response.js';
import type { AppWorkerResponseStageProps, DispatchAppWorkerResponseStage } from '../../../../../../node_modules/vinext/dist/server/app-worker-stages.js';
import { buildAppPageTags } from '../../../../../../node_modules/vinext/dist/server/implicit-tags.js';
import { withResponseStageCacheability } from '../../../../../../node_modules/vinext/dist/server/response-stage-cacheability.js';
import { beginRouteCacheability } from '../../../../../../node_modules/vinext/dist/shims/cacheability-classification.js';

type StageOptions = { cache: 'bypass' | 'shared' };
const stages = vi.hoisted(() => ({
  request: vi.fn<(request: Request, dispatch: DispatchAppWorkerResponseStage) => Promise<Response>>(),
  response: vi.fn<(request: Request, props: AppWorkerResponseStageProps, options: StageOptions) => Promise<Response>>(),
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
      _dispatchRequestStage: unknown, options: StageOptions,
    ) => stages.response(request, props, options),
  }),
}));
vi.mock('@/app/workshop/[locale]/(site)/(consumer)/configurations/LocalPreviewWorkspace', () => ({ LocalPreviewWorkspace: () => null }));
vi.mock('#workshop/provider/cache-headers', () => vi.importActual<Record<string, unknown>>(
  pathToFileURL(resolve(process.cwd(), 'src/platform/providers/cloudflare/cache-headers.ts')).href,
));
const { config, createWorkshopLocaleProxy } = await vi.importActual<{
  config: { matcher: readonly string[] };
  createWorkshopLocaleProxy: typeof import('@/proxy').createWorkshopLocaleProxy;
}>(
  pathToFileURL(resolve(process.cwd(), 'src/proxy.ts')).href,
);

type Store = Parameters<typeof createVinextResponseStoreHandler>[0];

const consumerSegments = ['workshop', '[locale]', '(site)', '(consumer)'];
// vinext's build allows a canonical loading shell only for a route with a
// main-tree loading boundary: Configurations has `loading.tsx`, while the
// directory streams its own Suspense fallback inside the page.
const pages = {
  directory: {
    route: {
      isDynamic: true, pattern: '/workshop/[locale]', page: {}, routeSegments: [...consumerSegments, '(registry)'],
      canUseCanonicalLoadingShell: false,
    },
    revalidate: directoryPage.revalidate,
    isForceStatic: false,
  },
  configurations: {
    route: {
      isDynamic: true, pattern: '/workshop/[locale]/configurations', page: {},
      routeSegments: [...consumerSegments, 'configurations'], canUseCanonicalLoadingShell: true,
    },
    revalidate: configurationsPage.revalidate,
    isForceStatic: configurationsPage.dynamic === 'force-static',
  },
};

// The installed request stage, Workshop Proxy, Response Store adapter and
// completed-response admission run as deployed. The page body and the remote
// store are the fixture boundaries; the store records every operation.
function fixture() {
  const entries = new Map<string, Response>();
  const storeOperations: string[] = [];
  const unused = async (): Promise<never> => { throw new Error('Unexpected storage operation'); };
  const store: Store = {
    fetch: async (request) => {
      storeOperations.push('fetch');
      return entries.get(request.url)?.clone()
        ?? new Response(null, { status: 404, headers: { 'X-Workers-Response-Store': 'MISS' } });
    },
    put: async (request, response) => {
      storeOperations.push('put');
      entries.set(request.url, response.clone());
      return { backingStoreUpdated: true, edgePurgeAccepted: true };
    },
    purge: unused, refresh: unused, invalidate: unused, getTagExpiration: unused,
  };
  const pending: Promise<unknown>[] = [];
  const context = { waitUntil(promise: Promise<unknown>) { pending.push(promise); }, passThroughOnException() {} };
  const handler = createVinextResponseStoreHandler(store);
  const requestHandler = createAppRscRequestHandler({
    basePath: '', buildId: 'directory-prefetch-cache-test',
    configHeaders: [], configRedirects: [], configRewrites: { beforeFiles: [], afterFiles: [], fallback: [] },
    clearRequestContext() {}, draftModeSecret: 'directory-prefetch-cache-test', registerCacheAdapters() {},
    i18nConfig: null, isDev: false, hasInterceptionId: () => false,
    matchRoute(pathname) {
      const match = /^\/workshop\/(en|zh)(\/configurations)?$/u.exec(pathname);
      const page = match?.[2] ? pages.configurations : pages.directory;
      return match ? { route: page.route, params: { locale: match[1]! } } : null;
    },
    publicFiles: new Set(), staticParamsMap: {}, trailingSlash: false,
    setNavigationContext() {}, renderNotFound: async () => new Response(null, { status: 404 }),
    renderPagesFallback: async () => null,
    dispatchMatchedRouteHandler: unused,
    dispatchMatchedPage: unused,
    runMiddleware: (options) => applyAppMiddleware({
      ...options, isProxy: true,
      module: { config, proxy: createWorkshopLocaleProxy(createWorkshopAccessProxy({
        environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
        readAccess: async () => ({ kind: 'unauthenticated' }),
      })) },
    }),
  });
  stages.request.mockImplementation((request, dispatch) => requestHandler(request, context, false, dispatch));
  stages.response.mockImplementation((request, props, options) => {
    if (props.kind !== 'app-page') throw new Error('Expected a Workshop page');
    const page = props.routePattern === pages.directory.route.pattern ? pages.directory : pages.configurations;
    return withResponseStageCacheability({
      buildId: undefined, cache: options.cache, context, rawManifest: undefined, registerCacheAdapters() {},
      request, forceDynamic: props.forceDynamic === true, recomposesRequestScopedHeaders: props.isRscRequest,
      policyHeaders: props.cacheability.policyHeaders, probeMode: props.cacheability.probeMode,
      representation: props.cacheability.representation,
      resolvedRoutePathname: props.cacheability.resolvedRoutePathname,
    }, (stageContext) => runWithExecutionContext(stageContext, async () => {
      beginRouteCacheability('app-page', props.cleanPathname);
      const body = new Response(`${props.cleanPathname}:${props.renderMode}`).body!;
      const response = buildAppPageRscResponse(body, {
        middlewareContext: { headers: null, status: null },
        policy: resolveAppPageRscResponsePolicy({
          isDraftMode: false, isDynamicError: false, isForceDynamic: false, isStaticEligible: true,
          isForceStatic: page.isForceStatic, isProduction: true,
          revalidateSeconds: page.revalidate, dynamicUsedDuringBuild: false,
        }),
      });
      return finalizeAppPageCacheabilityEvaluationResponse(response, {
        consumeDynamicUsage,
        isStaticEligible: true,
        consumeRenderObservationState: () => ({ dynamicFetches: [], requestApis: [] }),
        getPageTags: () => buildAppPageTags(props.cleanPathname, [], page.route.routeSegments),
        revalidateSeconds: page.revalidate,
      });
    }));
  });

  /** An RSC request as the browser router sends it while Configurations is visible. */
  async function fetchRsc(pathname: string, locale: string, renderMode: 'navigation' | 'prefetch-loading-shell') {
    const headers = createRscRequestHeaders(renderMode === 'navigation' ? {} : {
      prefetchRouterState: { pathAndSearch: '/workshop/configurations', routeId: `route:/workshop/${locale}/configurations` },
      nextUrl: '/workshop/configurations',
      renderMode,
    });
    if (renderMode === 'prefetch-loading-shell') headers.set('Next-Router-Segment-Prefetch', '1');
    headers.set('Cookie', `daoyuan.locale=${locale}`);
    const url = new URL(await createRscRequestUrl(pathname, headers), 'https://workshop.example');
    const response = await handler.fetch(new Request(url, { headers }), {} as Parameters<typeof handler.fetch>[1], context);
    const body = await response.text();
    while (pending.length) await Promise.all(pending.splice(0));
    return { response, body };
  }

  return { fetchRsc, storeOperations };
}

let previousAdapter: ReturnType<typeof getCdnCacheAdapter>;
beforeEach(() => {
  previousAdapter = getCdnCacheAdapter();
  setCdnCacheAdapter(createResponseStoreCdnCacheAdapter({}));
  stages.request.mockReset();
  stages.response.mockReset();
});
afterEach(() => setCdnCacheAdapter(previousAdapter));

describe('directory loading-shell prefetch', () => {
  it.each(['en', 'zh'])('answers the %s shell from Configurations without reading or writing the Response Store', async (locale) => {
    const { fetchRsc, storeOperations } = fixture();

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const { response, body } = await fetchRsc('/workshop', locale, 'prefetch-loading-shell');
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('text/x-component');
      expect(response.headers.get('cache-control')).toContain('no-store');
      expect(body).toBe(`/workshop/${locale}:prefetch-loading-shell`);
    }
    expect(storeOperations).toEqual([]);
  });

  it('keeps the directory navigation payload in the shared cache', async () => {
    const { fetchRsc } = fixture();
    await fetchRsc('/workshop', 'zh', 'prefetch-loading-shell');

    const first = await fetchRsc('/workshop', 'zh', 'navigation');
    const second = await fetchRsc('/workshop', 'zh', 'navigation');

    expect(first.response.headers.get('x-vinext-cache')).toBe('MISS');
    expect(second.response.headers.get('x-vinext-cache')).toBe('HIT');
    expect(second.body).toBe('/workshop/zh:navigation');
  });

  it('keeps sharing the canonical Configurations loading shell', async () => {
    const { fetchRsc } = fixture();

    const first = await fetchRsc('/workshop/configurations', 'zh', 'prefetch-loading-shell');
    const second = await fetchRsc('/workshop/configurations', 'zh', 'prefetch-loading-shell');

    expect(first.response.headers.get('x-vinext-cache')).toBe('MISS');
    expect(second.response.headers.get('x-vinext-cache')).toBe('HIT');
    expect(second.body).toBe(first.body);
  });
});
