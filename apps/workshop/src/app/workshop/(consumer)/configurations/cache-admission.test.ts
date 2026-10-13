// @vitest-environment node

import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import createResponseStoreCdnCacheAdapter from '@vinext/cloudflare/cache/response-store-cdn.runtime';
import { encodeCloudflareCacheTag } from '@vinext/cloudflare/cache/cdn-adapter.runtime';
import { getCdnCacheAdapter, setCdnCacheAdapter } from 'vinext/shims/cdn-cache';
import { consumeDynamicUsage } from 'vinext/shims/headers';
import { runWithExecutionContext } from 'vinext/shims/request-context';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createWorkshopAccessProxy } from '@/modules/access/server';
import { dynamic, revalidate } from '@/app/workshop/(consumer)/configurations/page';
import { applyAppMiddleware } from '../../../../../node_modules/vinext/dist/server/app-middleware.js';
import { createAppRscRequestHandler } from '../../../../../node_modules/vinext/dist/server/app-rsc-handler.js';
import { createRscRequestUrl } from '../../../../../node_modules/vinext/dist/server/app-rsc-cache-busting.js';
import { finalizeAppPageCacheabilityEvaluationResponse } from '../../../../../node_modules/vinext/dist/server/app-page-cache-finalizer.js';
import {
  buildAppPageHtmlResponse, buildAppPageRscResponse,
  resolveAppPageHtmlResponsePolicy, resolveAppPageRscResponsePolicy,
} from '../../../../../node_modules/vinext/dist/server/app-page-response.js';
import { buildAppPageTags } from '../../../../../node_modules/vinext/dist/server/implicit-tags.js';
import { createWorkerCacheabilityAdmissionContext, finalizeWorkerCacheabilityResponse } from '../../../../../node_modules/vinext/dist/server/cacheability-request.js';
import { beginRouteCacheability } from '../../../../../node_modules/vinext/dist/shims/cacheability-classification.js';

vi.mock('@/app/workshop/(consumer)/configurations/LocalPreviewWorkspace', () => ({ LocalPreviewWorkspace: () => null }));
vi.mock('#workshop/provider/cache-headers', () => vi.importActual<Record<string, unknown>>(
  pathToFileURL(resolve(process.cwd(), 'src/platform/providers/cloudflare/cache-headers.ts')).href,
));
const { config } = await vi.importActual<{ config: { matcher: readonly string[] } }>(
  pathToFileURL(resolve(process.cwd(), 'src/proxy.ts')).href,
);
const pathname = '/workshop/configurations';
const adapter = createResponseStoreCdnCacheAdapter({});
let previous: ReturnType<typeof getCdnCacheAdapter>;
beforeEach(() => { previous = getCdnCacheAdapter(); setCdnCacheAdapter(adapter); });
afterEach(() => setCdnCacheAdapter(previous));

// Run the installed page response policy and completed-response admission with
// the actual route exports and Proxy. Browser-owned preview state is not SSR data.
async function renderConfiguration(representation: 'html' | 'rsc', responseHeaders?: HeadersInit) {
  const headers = new Headers(representation === 'rsc' ? { RSC: '1', Accept: 'text/x-component' } : { Accept: 'text/html' });
  const url = new URL(`https://workshop.example${pathname}`);
  const request = new Request(representation === 'rsc' ? new URL(await createRscRequestUrl(pathname, headers), url) : url, { headers });
  const route = { isDynamic: false, pattern: pathname, routeSegments: ['workshop', '(consumer)', 'configurations'], page: {} };
  async function renderPage(middlewareContext: { headers: Headers | null; status: number | null }) {
      beginRouteCacheability('app-page', pathname);
      const revalidateSeconds = revalidate;
      const policy = {
        isDraftMode: false, isDynamicError: false, isForceDynamic: false,
        isStaticEligible: true, isForceStatic: dynamic === 'force-static', isProduction: true, revalidateSeconds,
      };
      const body = new Response('configuration shell').body!;
      const response = representation === 'rsc'
        ? buildAppPageRscResponse(body, {
            middlewareContext,
            policy: resolveAppPageRscResponsePolicy({ ...policy, dynamicUsedDuringBuild: false }),
          })
        : buildAppPageHtmlResponse(body, {
            middlewareContext,
            policy: resolveAppPageHtmlResponsePolicy({ ...policy, dynamicUsedDuringRender: false, hasScriptNonce: false }),
          });
      new Headers(responseHeaders).forEach((value, name) => response.headers.set(name, value));
      const evaluated = finalizeAppPageCacheabilityEvaluationResponse(response, {
        consumeDynamicUsage,
        isStaticEligible: true,
        consumeRenderObservationState: () => ({ dynamicFetches: [], requestApis: [] }),
        getPageTags: () => buildAppPageTags(pathname, [], ['workshop', '(consumer)', 'configurations']),
        revalidateSeconds,
      });
      return evaluated;
  }
  const handler = createAppRscRequestHandler({
    basePath: '', buildId: 'configuration-cache-test',
    configHeaders: [], configRedirects: [], configRewrites: { beforeFiles: [], afterFiles: [], fallback: [] },
    clearRequestContext() {}, draftModeSecret: 'configuration-cache-test', registerCacheAdapters() {},
    i18nConfig: null, isDev: false, hasInterceptionId: () => false,
    matchRoute: (path) => path === pathname ? { route, params: {} } : null,
    publicFiles: new Set(), staticParamsMap: {}, trailingSlash: false,
    setNavigationContext() {}, renderNotFound: async () => new Response(null, { status: 404 }),
    renderPagesFallback: async () => null,
    dispatchMatchedRouteHandler: async () => { throw new Error('Expected a page'); },
    runMiddleware: (options) => applyAppMiddleware({
      ...options, isProxy: true,
      module: { config, proxy: createWorkshopAccessProxy({
        environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
        readAccess: async () => ({ kind: 'unauthenticated' }),
      }) },
    }),
    dispatchMatchedPage: ({ middlewareContext }) => renderPage(middlewareContext),
  });
  return handler(request, { waitUntil() {} }, false, async (stageRequest, _props, options) => {
    expect(options.cache).toBe('shared');
    const responseContext = createWorkerCacheabilityAdmissionContext(
      { waitUntil() {} }, stageRequest, undefined, undefined, true,
    );
    return runWithExecutionContext(responseContext, async () => finalizeWorkerCacheabilityResponse(
      await renderPage({ headers: null, status: null }), responseContext,
    ));
  });
}

it.each(['html', 'rsc'] as const)('admits anonymous configuration %s to the one-year consumer cache', async (representation) => {
  const response = await renderConfiguration(representation);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toContain('max-age=0, must-revalidate');
  expect(response.headers.get('cloudflare-cdn-cache-control')).toMatch(/(?:^|, )max-age=31536000(?:,|$)/u);
  expect(response.headers.get('cache-tag')?.split(',')).toContain(encodeCloudflareCacheTag('_N_T_/workshop/(consumer)/layout'));
  expect(response.headers.get('set-cookie')).toBeNull();
  expect(await response.text()).toBe('configuration shell');
});

it.each([
  ['Set-Cookie', 'session=private; HttpOnly'],
  ['Cache-Control', 'private, no-store'],
])('preserves the final %s veto for the public configuration shell', async (header, value) => {
  const response = await renderConfiguration('rsc', { [header]: value });
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(response.headers.get('cloudflare-cdn-cache-control')).toBeNull();
  expect(response.headers.get('cache-tag')).toBeNull();
});
