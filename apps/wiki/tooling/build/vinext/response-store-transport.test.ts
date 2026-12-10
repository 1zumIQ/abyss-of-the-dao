// @vitest-environment node

import { createVinextResponseStoreHandler } from '@vinext/cloudflare/cache/response-store-adapter.worker';
import createResponseStoreCdnCacheAdapter from '@vinext/cloudflare/cache/response-store-cdn.runtime';
import { getCdnCacheAdapter, setCdnCacheAdapter } from 'vinext/shims/cdn-cache';
import { consumeDynamicUsage, headersContextFromRequest, runWithHeadersContext } from 'vinext/shims/headers';
import { runWithExecutionContext } from 'vinext/shims/request-context';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

type Store = Parameters<typeof createVinextResponseStoreHandler>[0];
const pagePath = '/v53/lore';
const storeMiss = () => new Response(null, { status: 404, headers: { 'X-Workers-Response-Store': 'MISS' } });

// Substitute only remote storage. Like the published store, a stored response
// without an authored ETag is served with one naming its object and revision.
function responseStore() {
  const entries = new Map<string, { body: ArrayBuffer; init: ResponseInit; revision: number }>();
  let revision = 0;
  let invalidatedAt = 0;
  const unused = async (): Promise<never> => { throw new Error('Unexpected storage operation'); };
  const store = {
    fetch: vi.fn<Store['fetch']>(async (request) => {
      const entry = entries.get(request.url);
      if (!entry) return storeMiss();
      const headers = new Headers(entry.init.headers);
      if (!headers.has('ETag')) {
        headers.set('ETag', `W/"${encodeURIComponent(`runtime-cache/test/${new URL(request.url).search}`)}:${entry.revision}"`);
      }
      headers.set('X-Workers-Response-Store', 'BLOB-FRESH');
      return new Response(entry.body.slice(0), { status: entry.init.status, headers });
    }),
    put: vi.fn<Store['put']>(async (request, response) => {
      const body = await response.arrayBuffer();
      const headers = new Headers(response.headers);
      const generatedAt = Number(headers.get('X-Workers-Response-Store-Generated-At'));
      headers.delete('X-Workers-Response-Store-Generated-At');
      headers.delete('Content-Length');
      if (invalidatedAt === 0 || generatedAt > invalidatedAt) {
        entries.set(request.url, { body, init: { status: response.status, headers }, revision: ++revision });
      }
      return { backingStoreUpdated: true, edgePurgeAccepted: true };
    }),
    refresh: unused, invalidate: unused, purge: unused, getTagExpiration: unused,
  } satisfies Store;
  return { entries, store, invalidateAt(timestamp: number) { invalidatedAt = timestamp; entries.clear(); } };
}

function drain(pending: Promise<unknown>[]) {
  return (async () => { while (pending.length) await Promise.all(pending.splice(0)); })();
}

// Keep routing, cache identity, admission, storage policy and validation in the
// installed runtime. Only the page body and remote storage are fixture boundaries.
function pageFixture() {
  const { entries, store } = responseStore();
  const pending: Promise<unknown>[] = [];
  const context = { waitUntil(promise: Promise<unknown>) { pending.push(promise); }, passThroughOnException() {} };
  const unused = async (): Promise<never> => { throw new Error('Unexpected dispatch'); };
  const route = { isDynamic: false, pattern: pagePath, page: {}, routeSegments: ['v53', 'lore'] };
  const requestHandler = createAppRscRequestHandler({
    basePath: '', buildId: 'response-store-transport-test',
    configHeaders: [], configRedirects: [], configRewrites: { beforeFiles: [], afterFiles: [], fallback: [] },
    clearRequestContext() {}, draftModeSecret: 'response-store-transport-test', registerCacheAdapters() {},
    i18nConfig: null, isDev: false, hasInterceptionId: () => false,
    matchRoute: pathname => (pathname === pagePath ? { route, params: {} } : null),
    publicFiles: new Set(), staticParamsMap: {}, trailingSlash: false,
    setNavigationContext() {}, renderNotFound: async () => new Response(null, { status: 404 }),
    renderPagesFallback: async () => null,
    dispatchMatchedRouteHandler: unused,
    dispatchMatchedPage: unused,
  });
  stages.request.mockImplementation((request, dispatch) => requestHandler(request, context, false, dispatch));
  stages.response.mockImplementation(async (request, props) => {
    if (!isAppWorkerResponseStageProps(props) || props.kind !== 'app-page') throw new Error('Expected a page');
    const admission = createWorkerCacheabilityAdmissionContext(context, request, undefined, undefined, true);
    return runWithExecutionContext(admission, () => runWithHeadersContext(headersContextFromRequest(request), async () => {
      beginRouteCacheability('app-page', props.routePattern);
      const body = new Response('lore page').body;
      const policyOptions = {
        isDraftMode: false, isDynamicError: false, isForceDynamic: false, isForceStatic: false,
        isProduction: true, isStaticEligible: true, revalidateSeconds: 31_536_000,
      };
      const middlewareContext = { headers: null, status: null };
      const response = props.isRscRequest
        ? buildAppPageRscResponse(body!, {
            middlewareContext,
            policy: resolveAppPageRscResponsePolicy({ ...policyOptions, dynamicUsedDuringBuild: false }),
          })
        : buildAppPageHtmlResponse(body!, {
            middlewareContext,
            policy: resolveAppPageHtmlResponsePolicy({
              ...policyOptions, dynamicUsedDuringRender: false, hasScriptNonce: false,
            }),
          });
      const evaluated = finalizeAppPageCacheabilityEvaluationResponse(response, {
        consumeDynamicUsage,
        isStaticEligible: true,
        consumeRenderObservationState: () => ({ dynamicFetches: [], requestApis: [] }),
        getPageTags: () => buildAppPageTags(props.cleanPathname, [], route.routeSegments),
        revalidateSeconds: 31_536_000,
      });
      return finalizeWorkerCacheabilityResponse(evaluated, admission);
    }));
  });
  const handler = createVinextResponseStoreHandler(store);
  const environment = {} as Parameters<typeof handler.fetch>[1];

  // The production report was a public RSC prefetch; HTML documents share the path.
  async function fetchPage(representation: 'html' | 'rsc-prefetch', init: { method?: string; headers?: HeadersInit } = {}) {
    const headers = new Headers(init.headers);
    headers.set('Accept', representation === 'html' ? 'text/html' : 'text/x-component');
    if (representation === 'rsc-prefetch') {
      headers.set('RSC', '1');
      headers.set('Next-Router-Prefetch', '1');
      headers.set('Next-Router-Segment-Prefetch', '1');
    }
    const path = representation === 'html' ? pagePath : await createRscRequestUrl(pagePath, headers);
    const response = await handler.fetch(new Request(new URL(path, 'https://wiki.example'), {
      method: init.method ?? 'GET', headers,
    }), environment, context);
    const body = await response.text();
    await drain(pending);
    return { response, body };
  }

  return { entries, fetchPage, store };
}

let previousAdapter: ReturnType<typeof getCdnCacheAdapter>;
beforeEach(() => {
  previousAdapter = getCdnCacheAdapter();
  setCdnCacheAdapter(createResponseStoreCdnCacheAdapter({}));
  stages.request.mockReset();
  stages.response.mockReset();
});
afterEach(() => {
  setCdnCacheAdapter(previousAdapter);
});

describe.each(['html', 'rsc-prefetch'] as const)('a stored %s page', representation => {
  async function storedPage(method = 'GET') {
    const fixture = pageFixture();
    expect((await fixture.fetchPage(representation, { method })).response.headers.get('X-Vinext-Cache')).toBe('MISS');
    const hit = await fixture.fetchPage(representation, { method });
    expect(hit.response.headers.get('X-Vinext-Cache')).toBe('HIT');
    const etag = hit.response.headers.get('ETag');
    expect(etag).toMatch(/^W\/"runtime-cache%2F.+:1"$/u);
    return { ...fixture, etag: etag!, hit };
  }

  function expectStoredEntryKept(fixture: Awaited<ReturnType<typeof storedPage>>) {
    expect(stages.response).toHaveBeenCalledOnce();
    expect(fixture.store.put).toHaveBeenCalledOnce();
  }

  it.each(['GET', 'HEAD'])('answers a %s carrying its store ETag with 304 without replacing it', async method => {
    const fixture = await storedPage(method);
    for (const validator of [fixture.etag, `"other", ${fixture.etag}`, '*']) {
      const { response, body } = await fixture.fetchPage(representation, {
        method, headers: { 'If-None-Match': validator },
      });
      expect(response.status).toBe(304);
      expect(response.headers.get('X-Vinext-Cache')).toBe('HIT');
      expect(response.headers.get('ETag')).toBe(fixture.etag);
      expect(body).toBe('');
    }
    const after = await fixture.fetchPage(representation, { method });
    expect(after.response.status).toBe(200);
    expect(after.response.headers.get('ETag')).toBe(fixture.etag);
    expect(after.body).toBe(fixture.hit.body);
    expectStoredEntryKept(fixture);
  });

  it('answers an unsatisfied If-Match with 412 from the stored entry', async () => {
    const fixture = await storedPage();
    // If-Match uses strong comparison, so the stored weak ETag cannot satisfy it.
    for (const validator of ['"deliberately-different"', fixture.etag]) {
      const { response, body } = await fixture.fetchPage(representation, { headers: { 'If-Match': validator } });
      expect(response.status).toBe(412);
      expect(response.headers.get('X-Vinext-Cache')).toBe('HIT');
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(body).toBe('');
    }
    // If-Match precedes If-None-Match.
    expect((await fixture.fetchPage(representation, {
      headers: { 'If-Match': '"deliberately-different"', 'If-None-Match': fixture.etag },
    })).response.status).toBe(412);
    const any = await fixture.fetchPage(representation, { headers: { 'If-Match': '*' } });
    expect(any.response.status).toBe(200);
    expect(any.body).toBe(fixture.hit.body);
    expectStoredEntryKept(fixture);
  });

  it.each<{ name: string; method: string; headers: Record<string, string> }>([
    { name: 'a nonmatching If-None-Match', method: 'GET', headers: { 'If-None-Match': '"previous"' } },
    { name: 'an invalid If-Modified-Since', method: 'GET', headers: { 'If-Modified-Since': 'yesterday' } },
    { name: 'a valid If-Modified-Since', method: 'GET', headers: { 'If-Modified-Since': 'Fri, 23 Oct 2026 00:00:00 GMT' } },
    { name: 'If-Unmodified-Since without a stored modification date', method: 'GET', headers: { 'If-Unmodified-Since': 'Thu, 01 Jan 1970 00:00:00 GMT' } },
    { name: 'If-Range without Range', method: 'GET', headers: { 'If-Range': '"previous"' } },
    { name: 'Range on HEAD', method: 'HEAD', headers: { Range: 'bytes=0-3' } },
    { name: 'Range, which a page ignores', method: 'GET', headers: { Range: 'bytes=0-3', 'If-Range': '"previous"' } },
  ])('serves the complete stored page for $name', async ({ method, headers }) => {
    const fixture = await storedPage(method);
    const { response, body } = await fixture.fetchPage(representation, { method, headers });
    expect(response.status).toBe(200);
    expect(response.headers.get('X-Vinext-Cache')).toBe('HIT');
    expect(response.headers.get('ETag')).toBe(fixture.etag);
    expect(body).toBe(fixture.hit.body);
    expectStoredEntryKept(fixture);
  });

  it('answers If-Match for an unstored page with 412 and still stores the page', async () => {
    const fixture = pageFixture();
    const first = await fixture.fetchPage(representation, { headers: { 'If-Match': '"deliberately-different"' } });
    expect(first.response.status).toBe(412);
    expect(first.response.headers.get('X-Vinext-Cache')).toBe('MISS');
    expect(fixture.store.put).toHaveBeenCalledOnce();
    const hit = await fixture.fetchPage(representation);
    expect(hit.response.headers.get('X-Vinext-Cache')).toBe('HIT');
    expect(hit.response.status).toBe(200);
    expect(stages.response).toHaveBeenCalledOnce();
  });
});

// Authored validators and partial responses belong to the Route Handler; the
// adapter may answer a fresh representation's generated store validator.
function handlerFixture(etag: string | null = '"complete"') {
  const { entries, store, invalidateAt } = responseStore();
  const handler = createVinextResponseStoreHandler(store);
  stages.request.mockImplementation((request, dispatch) => dispatch(
    request, { kind: 'app-route-handler' } as Parameters<DispatchAppWorkerResponseStage>[1], { cache: 'shared' },
  ));
  stages.response.mockImplementation(async request => new Response(request.method === 'HEAD' ? null : 'complete', {
    headers: {
      'Cache-Control': 'public, max-age=0, must-revalidate, no-transform',
      'Cloudflare-CDN-Cache-Control': 'public, max-age=60',
      'Content-Length': '8',
      ...(etag === null ? {} : { ETag: etag }),
    },
  }));
  const environment = {} as Parameters<typeof handler.fetch>[1];
  const context = { waitUntil() {}, passThroughOnException() {} };
  const fetch = ({ url = 'https://wiki.example/public.json', ...init }: {
    url?: string; method?: string; headers?: HeadersInit;
  } = {}) => handler.fetch(new Request(url, init), environment, context);
  return { entries, fetch, store, invalidateAt };
}

describe('a stored Route Handler response', () => {
  it('preserves the corresponding GET size on a cached HEAD', async () => {
    const { fetch } = handlerFixture();
    const get = await fetch();
    const size = (await get.arrayBuffer()).byteLength;
    await fetch({ method: 'HEAD' });
    const hit = await fetch({ method: 'HEAD' });
    expect(hit.headers.get('X-Vinext-Cache')).toBe('HIT');
    expect(hit.headers.get('Content-Length')).toBe(String(size));
    expect(hit.headers.has('X-Vinext-Response-Store-Head-Content-Length')).toBe(false);
    expect(await hit.text()).toBe('');
  });

  it('does not refill a fresh entry with a render started before invalidation', async () => {
    const { fetch, invalidateAt } = handlerFixture();
    let now = 100;
    // vinext's response store adapter (`@vinext/cloudflare/cache/response-store-adapter.worker`)
    // stamps each render's start with Date.now() and takes no clock; our code reads none here.
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    let signalStarted!: () => void;
    let releaseRender!: () => void;
    const started = new Promise<void>(resolve => { signalStarted = resolve; });
    const release = new Promise<void>(resolve => { releaseRender = resolve; });
    stages.response.mockImplementationOnce(async () => {
      signalStarted();
      await release;
      return new Response('obsolete', { headers: { 'Cloudflare-CDN-Cache-Control': 'public, max-age=60' } });
    });
    const pending = fetch();
    await started;
    now = 101;
    invalidateAt(now);
    now = 102;
    releaseRender();
    expect(await (await pending).text()).toBe('obsolete');
    expect(await (await fetch()).text()).toBe('complete');
    const hit = await fetch();
    expect(hit.headers.get('X-Vinext-Cache')).toBe('HIT');
    expect(await hit.text()).toBe('complete');
  });
  it.each(['GET', 'HEAD'])('answers its generated ETag on %s without executing the handler again', async method => {
    const { fetch, store } = handlerFixture(null);
    expect((await fetch({ method })).headers.get('X-Vinext-Cache')).toBe('MISS');
    const hit = await fetch({ method });
    const etag = hit.headers.get('ETag')!;
    const body = await hit.text();
    expect(hit.headers.get('X-Vinext-Cache')).toBe('HIT');
    expect(etag).toMatch(/^W\//u);

    const validated = await fetch({ method, headers: { 'If-None-Match': etag, 'Cache-Control': 'max-age=0' } });
    expect(validated.status).toBe(304);
    expect(validated.headers.get('X-Vinext-Cache')).toBe('HIT');
    expect(validated.headers.get('ETag')).toBe(etag);
    expect(await validated.text()).toBe('');

    const after = await fetch({ method });
    expect(after.status).toBe(200);
    expect(after.headers.get('X-Vinext-Cache')).toBe('HIT');
    expect(after.headers.get('ETag')).toBe(etag);
    expect(await after.text()).toBe(body);
    expect(stages.response).toHaveBeenCalledOnce();
    expect(store.put).toHaveBeenCalledOnce();
  });

  it.each(['missing', 'replaced', 'stale', 'updating'] as const)(
    'does not validate a generated ETag when its stored representation is %s',
    async state => {
      const { entries, fetch, store } = handlerFixture(null);
      await fetch();
      const etag = (await fetch()).headers.get('ETag')!;
      if (state === 'missing' || state === 'replaced') {
        entries.clear();
        if (state === 'replaced') await fetch();
      } else {
        const read = store.fetch.getMockImplementation()!;
        store.fetch.mockImplementationOnce(async request => {
          const response = await read(request);
          response.headers.set(state === 'stale' ? 'X-Workers-Response-Store' : 'CF-Cache-Status',
            state === 'stale' ? 'BLOB-STALE' : 'UPDATING');
          return response;
        });
      }
      const renders = stages.response.mock.calls.length;
      const response = await fetch({ headers: { 'If-None-Match': etag } });
      expect(response.status).toBe(200);
      expect(response.headers.get('X-Vinext-Cache')).toBe(state === 'replaced' ? 'HIT' : 'BYPASS');
      expect(await response.text()).toBe('complete');
      expect(stages.response).toHaveBeenCalledTimes(renders + (state === 'replaced' ? 0 : 1));
    },
  );

  it('reuses a complete response and keeps query variants separate', async () => {
    const { fetch } = handlerFixture();
    stages.response.mockImplementation(async request => new Response(new URL(request.url).search, {
      headers: { 'Cache-Control': 'public, max-age=0, must-revalidate', 'Cloudflare-CDN-Cache-Control': 'public, max-age=60' },
    }));
    const query = (search: string) => fetch({ url: `https://wiki.example/public.json${search}` });
    expect((await query('?page=1')).headers.get('X-Vinext-Cache')).toBe('MISS');
    const hit = await query('?page=1');
    expect(hit.headers.get('X-Vinext-Cache')).toBe('HIT');
    expect(hit.headers.get('Cloudflare-CDN-Cache-Control')).toBeNull();
    expect(await hit.text()).toBe('?page=1');
    expect(await (await query('?page=2')).text()).toBe('?page=2');
    const differentQuery = await fetch({
      url: 'https://wiki.example/public.json?page=2', headers: { 'If-None-Match': hit.headers.get('ETag')! },
    });
    expect(differentQuery.status).toBe(200);
    expect(differentQuery.headers.get('X-Vinext-Cache')).toBe('HIT');
    expect(await differentQuery.text()).toBe('?page=2');
    expect(stages.response).toHaveBeenCalledTimes(2);
  });

  it.each([
    { header: 'If-None-Match', value: '"complete"', status: 304 },
    { header: 'If-None-Match', value: 'W/"complete"', status: 304 },
    { header: 'If-Modified-Since', value: 'Fri, 23 Oct 2026 00:00:00 GMT', status: 304 },
    { header: 'If-Match', value: '"different"', status: 412 },
    { header: 'If-Unmodified-Since', value: 'Thu, 01 Jan 1970 00:00:00 GMT', status: 412 },
  ])('sends $header to the handler and keeps the stored entry', async ({ header, value, status }) => {
    const { fetch, store } = handlerFixture(header === 'If-None-Match' ? value : '"complete"');
    await fetch();
    stages.response.mockImplementationOnce(async request => {
      expect(request.headers.get(header)).toBe(value);
      return new Response(null, { status, headers: { ETag: '"complete"', 'Cache-Control': 'no-store, no-transform' } });
    });
    const response = await fetch({ headers: { [header]: value } });
    expect(response.status).toBe(status);
    expect(response.headers.get('X-Vinext-Cache')).toBe('BYPASS');
    expect(response.headers.get('Cache-Control')).toContain('no-transform');
    expect(store.put).toHaveBeenCalledOnce();
    expect(await (await fetch()).text()).toBe('complete');
  });

  it('sends GET Range to the handler and never stores its partial response', async () => {
    const { fetch, store } = handlerFixture();
    await fetch();
    stages.response.mockImplementationOnce(async () => new Response('comp', {
      status: 206,
      headers: { 'Content-Range': 'bytes 0-3/8', 'Cloudflare-CDN-Cache-Control': 'public, max-age=60' },
    }));
    const partial = await fetch({ headers: { Range: 'bytes=0-3' } });
    expect(partial.status).toBe(206);
    expect(partial.headers.get('X-Vinext-Cache')).toBe('BYPASS');
    expect(store.put).toHaveBeenCalledOnce();
    expect(await (await fetch()).text()).toBe('complete');
  });

  it.each<{ method: string; headers: Record<string, string> }>([
    { method: 'HEAD', headers: { Range: 'bytes=0-3' } },
    { method: 'GET', headers: { 'If-Range': '"complete"' } },
  ])('serves $method with ignored $headers from the store', async ({ method, headers }) => {
    const { fetch } = handlerFixture();
    await fetch({ method });
    const response = await fetch({ method, headers });
    expect(response.status).toBe(200);
    expect(response.headers.get('X-Vinext-Cache')).toBe('HIT');
    expect(stages.response).toHaveBeenCalledOnce();
  });

  it.each([206, 304])('does not store a standalone %i response under a full representation key', async status => {
    const { fetch, store } = handlerFixture();
    stages.response.mockResolvedValueOnce(new Response(status === 206 ? 'part' : null, {
      status, headers: { 'Cloudflare-CDN-Cache-Control': 'public, max-age=60' },
    }));
    expect((await fetch()).headers.get('X-Vinext-Cache')).toBe('BYPASS');
    expect(store.put).not.toHaveBeenCalled();
    expect(await (await fetch()).text()).toBe('complete');
  });
});
