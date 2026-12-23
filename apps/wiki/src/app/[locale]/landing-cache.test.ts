// @vitest-environment node

import { createVinextResponseStoreHandler } from '@vinext/cloudflare/cache/response-store-adapter.worker';
import createResponseStoreCdnCacheAdapter from '@vinext/cloudflare/cache/response-store-cdn.runtime';
import { DEFAULT_VERSION_KEY, PUBLISHED_VERSION_KEYS, versionPath } from '@daoyuan/content/versioning';
import { getCdnCacheAdapter, setCdnCacheAdapter } from 'vinext/shims/cdn-cache';
import { headersContextFromRequest, runWithHeadersContext } from 'vinext/shims/headers';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { config, proxy } from '@/proxy';
import LandingPage, { dynamic } from './page';
import { applyAppMiddleware } from '../../../node_modules/vinext/dist/server/app-middleware.js';
import { createAppRscRequestHandler } from '../../../node_modules/vinext/dist/server/app-rsc-handler.js';
import type { DispatchAppWorkerResponseStage } from '../../../node_modules/vinext/dist/server/app-worker-stages.js';
import { getNextErrorDigest, parseNextRedirectDigest } from '../../../node_modules/vinext/dist/server/next-error-digest.js';

const stages = vi.hoisted(() => ({
  request: vi.fn<(request: Request, dispatch: DispatchAppWorkerResponseStage) => Promise<Response>>(),
  response: vi.fn<(request: Request, props: { resolvedUrl: string }) => Promise<Response>>(),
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
      request: Request, _environment: unknown, _context: unknown, props: { resolvedUrl: string },
    ) => stages.response(request, props),
  }),
}));
vi.mock('next/headers', () => import('vinext/shims/headers'));
vi.mock('next/navigation', () => import('vinext/shims/navigation.react-server'));

type Store = Parameters<typeof createVinextResponseStoreHandler>[0];

// Routing, the request stage's cache decision and the Response Store adapter
// run as installed; storage is an in-memory fake that records every operation.
function fixture() {
  const storeOperations: string[] = [];
  const unused = async (): Promise<never> => { throw new Error('Unexpected storage operation'); };
  const store: Store = {
    fetch: async (request) => {
      storeOperations.push(`fetch ${request.url}`);
      return new Response(null, { status: 404, headers: { 'X-Workers-Response-Store': 'MISS' } });
    },
    put: async (request) => {
      storeOperations.push(`put ${request.url}`);
      return { backingStoreUpdated: true, edgePurgeAccepted: true };
    },
    purge: unused, refresh: unused, invalidate: unused, getTagExpiration: unused,
  };
  const handler = createVinextResponseStoreHandler(store);
  const context = { waitUntil() {}, passThroughOnException() {} };
  // vinext's build marks a route force-dynamic from its segments'
  // `dynamic` export; the landing route has the page as its only segment.
  const landingRoute = {
    isDynamic: true, pattern: '/[locale]', page: {}, routeSegments: ['[locale]'],
    forceDynamic: dynamic === 'force-dynamic',
  };
  const requestHandler = createAppRscRequestHandler({
    basePath: '', buildId: 'landing-cache-test',
    configHeaders: [], configRedirects: [], configRewrites: { beforeFiles: [], afterFiles: [], fallback: [] },
    clearRequestContext() {}, draftModeSecret: 'landing-cache-test', registerCacheAdapters() {},
    i18nConfig: null, isDev: false, hasInterceptionId: () => false,
    matchRoute(pathname) {
      const match = /^\/(en|zh)$/u.exec(pathname);
      return match ? { route: landingRoute, params: { locale: match[1]! } } : null;
    },
    publicFiles: new Set(), staticParamsMap: {}, trailingSlash: false,
    setNavigationContext() {}, renderNotFound: async () => new Response(null, { status: 404 }),
    renderPagesFallback: async () => null,
    dispatchMatchedRouteHandler: unused,
    dispatchMatchedPage: unused,
    runMiddleware: options => applyAppMiddleware({ ...options, isProxy: true, module: { config, proxy } }),
  });
  stages.request.mockImplementation((request, dispatch) => requestHandler(request, context, false, dispatch));
  // The response stage renders the real page and answers its redirect.
  stages.response.mockImplementation((request, props) => runWithHeadersContext(
    headersContextFromRequest(request),
    async () => {
      const { pathname, searchParams } = new URL(props.resolvedUrl, request.url);
      try {
        await LandingPage({
          params: Promise.resolve({ locale: pathname.split('/')[1] ?? '' }),
          searchParams: Promise.resolve(Object.fromEntries(searchParams)),
        });
      } catch (error) {
        const redirect = parseNextRedirectDigest(getNextErrorDigest(error) ?? '');
        if (redirect) return new Response(null, { status: redirect.status, headers: { Location: redirect.url } });
        throw error;
      }
      throw new Error('Expected the landing page to redirect');
    },
  ));

  return {
    storeOperations,
    request: (path: string, headers?: HeadersInit) => handler.fetch(
      new Request(new URL(path, 'https://wiki.example'), { headers: { Accept: 'text/html', ...headers } }),
      {} as Parameters<typeof handler.fetch>[1],
      context,
    ),
  };
}

const savedVersion = PUBLISHED_VERSION_KEYS.find(version => version !== DEFAULT_VERSION_KEY)!;

let previousAdapter: ReturnType<typeof getCdnCacheAdapter>;
beforeEach(() => {
  previousAdapter = getCdnCacheAdapter();
  setCdnCacheAdapter(createResponseStoreCdnCacheAdapter({}));
  stages.request.mockReset();
  stages.response.mockReset();
});
afterEach(() => setCdnCacheAdapter(previousAdapter));

it.each([
  ['an anonymous visitor', '/', {}, `${versionPath(DEFAULT_VERSION_KEY)}?fromHome=true`],
  ['a saved published version', '/', { Cookie: `default-version=${savedVersion}` }, versionPath(savedVersion)],
  ['a Chinese preference', '/', { Cookie: 'daoyuan.locale=zh' }, `/zh${versionPath(DEFAULT_VERSION_KEY)}?fromHome=true`],
  ['an explicit Chinese address', '/zh', { 'Accept-Language': 'en' }, `/zh${versionPath(DEFAULT_VERSION_KEY)}?fromHome=true`],
  ['a campaign link', '/?utm_source=a&ref=b', {}, `${versionPath(DEFAULT_VERSION_KEY)}?utm_source=a&ref=b&fromHome=true`],
  ['in-app navigation', '/', { Accept: 'text/x-component' }, `${versionPath(DEFAULT_VERSION_KEY)}?fromHome=true`],
])('redirects %s without reading or writing the Response Store', async (_visitor, path, headers, location) => {
  const { request, storeOperations } = fixture();

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await request(path, headers);
    expect(response.status).toBe(307);
    expect(response.headers.get('Location')).toBe(location);
  }
  expect(storeOperations).toEqual([]);
});

it.each([
  ['/', 'Cookie, Accept-Language, Accept'],
  ['/zh', 'Accept'],
])('never stores the redirect of %s and varies it by what chose it', async (path, vary) => {
  const response = await fixture().request(path);

  expect(response.headers.get('Cache-Control')).toContain('no-store');
  expect(response.headers.get('Vary')).toBe(vary);
});
