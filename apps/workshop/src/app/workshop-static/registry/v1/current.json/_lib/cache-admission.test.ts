// @vitest-environment node

import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CloudflareCdnCacheAdapter } from '@vinext/cloudflare/cache/cdn-adapter.runtime';
import { getCdnCacheAdapter, setCdnCacheAdapter } from 'vinext/shims/cdn-cache';
import {
  consumeDynamicUsage, getAndClearPendingCookies, getDraftModeCookieHeader,
  headersContextFromRequest, markDynamicUsage, runWithHeadersContext, setHeadersAccessPhase,
} from 'vinext/shims/headers';
import { runWithExecutionContext } from 'vinext/shims/request-context';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createWorkshopAccessProxy } from '@/modules/access/server';
import { dynamic } from '@/app/workshop-static/registry/v1/current.json/route';
import { createWorkshopRegistryCurrentPointerHttpHandlers } from '@/app/workshop-static/registry/v1/current.json/_lib/handlers';
import type { WorkshopRegistryCurrentPointerStorePort } from '@/platform/blob';
import { applyAppMiddleware } from '../../../../../../../node_modules/vinext/dist/server/app-middleware.js';
import { executeAppRouteHandler } from '../../../../../../../node_modules/vinext/dist/server/app-route-handler-execution.js';
import { createWorkerCacheabilityAdmissionContext, finalizeWorkerCacheabilityResponse } from '../../../../../../../node_modules/vinext/dist/server/cacheability-request.js';
import { beginRouteCacheability, markRouteCacheabilityDynamic } from '../../../../../../../node_modules/vinext/dist/shims/cacheability-classification.js';

vi.mock('#workshop/provider/cache-headers', () => vi.importActual<Record<string, unknown>>(
  pathToFileURL(resolve(process.cwd(), 'src/platform/providers/cloudflare/cache-headers.ts')).href,
));
// Like src/proxy.test.ts, load the framework entry as a module rather than
// turning its matcher into a second hand-maintained list in the fixture.
const { config } = await vi.importActual<{ config: { matcher: readonly string[] } }>(
  pathToFileURL(resolve(process.cwd(), 'src/proxy.ts')).href,
);

const pathname = '/workshop-static/registry/v1/current.json';
const bytes = new TextEncoder().encode('{"generation":"1"}');
const etag = `"${createHash('sha256').update(bytes).digest('hex')}"`;
const adapter = new CloudflareCdnCacheAdapter();
let previousAdapter: ReturnType<typeof getCdnCacheAdapter>;
beforeEach(() => { previousAdapter = getCdnCacheAdapter(); setCdnCacheAdapter(adapter); });
afterEach(() => setCdnCacheAdapter(previousAdapter));

const readFresh: WorkshopRegistryCurrentPointerStorePort['readFresh'] = async () => ({
  metadata: {
    pathname: pathname.slice(1), url: 'https://private.example/current.json',
    contentType: 'application/json', contentDisposition: 'inline', cacheControl: 'no-store',
    etag: 'storage-etag', size: bytes.byteLength, uploadedAt: new Date(),
  },
  stream: new ReadableStream({ start(controller) { controller.enqueue(bytes); controller.close(); } }),
});

/** Exercise the installed middleware, dynamic handler and final CDN admission,
 * not just the headers returned by our handler before the framework sees them. */
async function requestPointer({
  method = 'GET', headers = {}, enabled = 'true', read = readFresh, path = pathname,
}: {
  method?: 'GET' | 'HEAD'; headers?: HeadersInit; enabled?: string;
  read?: WorkshopRegistryCurrentPointerStorePort['readFresh']; path?: string;
} = {}) {
  const request = new Request(`https://workshop.example${path}`, { method, headers: { Accept: 'application/json', ...Object.fromEntries(new Headers(headers)) } });
  const environment = { DAOYUAN_WORKSHOP_ZONE_ENABLED: enabled };
  const context = createWorkerCacheabilityAdmissionContext({ waitUntil() {} }, request, undefined, undefined, adapter.requiresCompletedResponseAdmission, adapter.responseVary);
  const handlers = createWorkshopRegistryCurrentPointerHttpHandlers({
    environment,
    getPointerStore: () => ({ readFresh: read, createIfAbsent: async () => { throw new Error('read only'); }, compareAndSwap: async () => { throw new Error('read only'); } }),
  });
  return runWithExecutionContext(context, () => runWithHeadersContext(headersContextFromRequest(request), async () => {
    const middlewareContext = { headers: null, requestHeaders: null, status: null };
    const middleware = await applyAppMiddleware({
      cleanPathname: path, context: middlewareContext, isProxy: true, request,
      module: { config, proxy: createWorkshopAccessProxy({ environment, readAccess: async () => ({ kind: 'unauthenticated' }) }) },
    });
    if (middleware.pathnameEligible) markRouteCacheabilityDynamic('middleware is eligible for this pathname');
    if (middleware.kind === 'response') return finalizeWorkerCacheabilityResponse(middleware.response, context);
    beginRouteCacheability('app-route', pathname);
    const response = await executeAppRouteHandler({
      request, handler: { dynamic }, handlerFn: method === 'HEAD' ? handlers.head : handlers.get,
      method, params: null, routePattern: pathname, cleanPathname: pathname,
      isProduction: true, isAutoHead: false, isDraftMode: false, middlewareContext,
      executionContext: context, revalidateSeconds: null,
      consumeDynamicUsage, markDynamicUsage, getAndClearPendingCookies, getDraftModeCookieHeader,
      setHeadersAccessPhase, clearRequestContext() {}, getCollectedFetchTags: () => [],
      buildPageCacheTags: () => [], isrRouteKey: (path) => path,
      isrSet: async () => { throw new Error('The pointer must not use a second ISR store'); },
      reportRequestError: (error) => { throw error; },
    });
    return finalizeWorkerCacheabilityResponse(response, context);
  }));
}

function expectPrivate(response: Response) {
  expect(response.headers.get('cache-control')).toContain('no-store');
  for (const header of ['cdn-cache-control', 'cloudflare-cdn-cache-control']) {
    expect(response.headers.get(header) ?? '').not.toMatch(/public|max-age=60/u);
  }
}

describe('Registry current pointer CDN admission', () => {
  it.each(['GET', 'HEAD'] as const)('retains the existing 60-second public policy for %s', async (method) => {
    const response = await requestPointer({ method });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate, no-transform');
    const edgePolicy = response.headers.get('cloudflare-cdn-cache-control') ?? response.headers.get('cdn-cache-control');
    expect(edgePolicy).toMatch(/(?:s-maxage|max-age)=60(?:,|$)/u);
    expect(response.headers.get('etag')).toBe(etag);
    expect(await response.text()).toBe(method === 'HEAD' ? '' : new TextDecoder().decode(bytes));
  });

  it('keeps conditional requests and byte identity intact', async () => {
    const response = await requestPointer({ headers: { 'If-None-Match': etag } });
    expect(response.status).toBe(304);
    expect(response.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate, no-transform');
    expect(response.headers.get('cloudflare-cdn-cache-control') ?? response.headers.get('cdn-cache-control')).toMatch(/(?:s-maxage|max-age)=60(?:,|$)/u);
    expect(response.headers.get('etag')).toBe(etag);
    expect(response.headers.get('cache-control')).toContain('no-transform');
    expect(await response.text()).toBe('');
  });

  it('keeps the disabled zone and missing pointer uncacheable', async () => {
    const disabled = await requestPointer({ enabled: 'false', read: async () => { throw new Error('Disabled zone read storage'); } });
    expect(disabled.status).toBe(404); expectPrivate(disabled);
    const missing = await requestPointer({ read: async () => null });
    expect(missing.status).toBe(404); expectPrivate(missing);
    const failed = await requestPointer({ read: async () => { throw new Error('storage unavailable'); } });
    expect(failed.status).toBe(503); expectPrivate(failed);
  });

  it('still applies the access gate to the opening directory API', async () => {
    const response = await requestPointer({ path: '/workshop/api/registry/opening-directory' });
    expect(response.status).toBe(401); expectPrivate(response);
  });
});
