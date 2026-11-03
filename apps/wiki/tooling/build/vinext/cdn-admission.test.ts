// @vitest-environment node

import createResponseStoreCdnCacheAdapter from '@vinext/cloudflare/cache/response-store-cdn.runtime';
import { encodeCloudflareCacheTag } from '@vinext/cloudflare/cache/cdn-adapter.runtime';
import { getCdnCacheAdapter, setCdnCacheAdapter } from 'vinext/shims/cdn-cache';
import {
  consumeDynamicUsage,
  headers,
  headersContextFromRequest,
  runWithHeadersContext,
} from 'vinext/shims/headers';
import { runWithExecutionContext } from 'vinext/shims/request-context';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { requestContextFromRequest } from '../../../node_modules/vinext/dist/config/request-context.js';
import { finalizeAppPageCacheabilityEvaluationResponse } from '../../../node_modules/vinext/dist/server/app-page-cache-finalizer.js';
import {
  buildAppPageHtmlResponse,
  buildAppPageRscResponse,
  resolveAppPageHtmlResponsePolicy,
  resolveAppPageRscResponsePolicy,
} from '../../../node_modules/vinext/dist/server/app-page-response.js';
import { finalizeAppRscResponse } from '../../../node_modules/vinext/dist/server/app-rsc-response-finalizer.js';
import { finalizeRouteHandlerResponse } from '../../../node_modules/vinext/dist/server/app-route-handler-response.js';
import {
  createWorkerCacheabilityAdmissionContext,
  finalizeWorkerCacheabilityResponse,
} from '../../../node_modules/vinext/dist/server/cacheability-request.js';
import {
  beginRouteCacheability,
  markRouteCacheabilityExplicitResponsePolicy,
} from '../../../node_modules/vinext/dist/shims/cacheability-classification.js';

const encoder = new TextEncoder();
const adapter = createResponseStoreCdnCacheAdapter({});
const pageTags = ['public-pages', '_N_T_/v53/lore'];

type PageResponseOptions = {
  representation?: 'html' | 'rsc';
  requestHeaders?: HeadersInit;
  responseHeaders?: HeadersInit;
  revalidateSeconds?: number;
  finishRender?: () => Promise<string>;
};

// Exercise the installed renderer/Worker boundaries with a small streamed page.
// No classification manifest is supplied: Wrangler uses runtime admission.
function renderPage({
  representation = 'rsc',
  requestHeaders,
  responseHeaders,
  revalidateSeconds = Infinity,
  finishRender = async () => 'complete',
}: PageResponseOptions = {}) {
  const request = new Request(`https://wiki.example/v53/lore${representation === 'rsc' ? '?_rsc' : ''}`, {
    headers: {
      Accept: representation === 'rsc' ? 'text/x-component' : 'text/html',
      ...(representation === 'rsc' ? { RSC: '1' } : {}),
      ...Object.fromEntries(new Headers(requestHeaders)),
    },
  });
  const context = createWorkerCacheabilityAdmissionContext(
    { waitUntil() {} },
    request,
    undefined,
    undefined,
    adapter.requiresCompletedResponseAdmission,
    undefined,
  );

  return runWithExecutionContext(context, () => runWithHeadersContext(
    headersContextFromRequest(request),
    async () => {
      beginRouteCacheability('app-page', '/v53/lore');
      let sentShell = false;
      const body = new ReadableStream<Uint8Array>({
        async pull(controller) {
          if (!sentShell) {
            sentShell = true;
            controller.enqueue(encoder.encode('route:'));
            return;
          }
          controller.enqueue(encoder.encode(await finishRender()));
          controller.close();
        },
      }, { highWaterMark: 0 });
      const policyOptions = {
        isDraftMode: false,
        isDynamicError: false,
        isForceDynamic: false,
        isForceStatic: false,
        isProduction: true,
        isStaticEligible: true,
        revalidateSeconds,
      };
      const middlewareContext = { headers: null, status: null };
      const pageResponse = representation === 'rsc'
        ? buildAppPageRscResponse(body, {
            middlewareContext,
            policy: resolveAppPageRscResponsePolicy({ ...policyOptions, dynamicUsedDuringBuild: false }),
          })
        : buildAppPageHtmlResponse(body, {
            middlewareContext,
            policy: resolveAppPageHtmlResponsePolicy({
              ...policyOptions,
              dynamicUsedDuringRender: false,
              hasScriptNonce: false,
            }),
          });
      new Headers(responseHeaders).forEach((value, name) => pageResponse.headers.set(name, value));
      const evaluated = finalizeAppPageCacheabilityEvaluationResponse(pageResponse, {
        consumeDynamicUsage,
        getPageTags: () => pageTags,
        isStaticEligible: true,
        consumeRenderObservationState: () => ({ dynamicFetches: [], requestApis: [] }),
        revalidateSeconds,
      });
      const finalized = await finalizeAppRscResponse(evaluated, request, {
        basePath: '',
        configHeaders: [],
        i18nConfig: null,
        requestContext: requestContextFromRequest(request),
      });
      return finalizeWorkerCacheabilityResponse(finalized, context);
    },
  ));
}

const pointerBytes = '{"generation":1}';
const pointerEtag = '"canonical-pointer-bytes"';

// Finalize an actual Route Handler response through the installed admission boundary.
async function finalizeRouteHandler({ method, status, headers }: {
  method: string;
  status: number;
  headers: Record<string, string>;
}) {
  const request = new Request('https://wiki.example/workshop-static/registry/v1/current.json', {
    method,
    headers: { Accept: 'application/json' },
  });
  const context = createWorkerCacheabilityAdmissionContext(
    { waitUntil() {} },
    request,
    undefined,
    undefined,
    adapter.requiresCompletedResponseAdmission,
    undefined,
  );
  return runWithExecutionContext(context, async () => {
    beginRouteCacheability('app-route', '/workshop-static/registry/v1/current.json');
    markRouteCacheabilityExplicitResponsePolicy();
    const routeResponse = finalizeRouteHandlerResponse(new Response(status === 304 ? null : pointerBytes, {
      status,
      headers: { 'Content-Type': 'application/json', ETag: pointerEtag, ...headers },
    }), { pendingCookies: [], isHead: method === 'HEAD' });
    const finalized = await finalizeAppRscResponse(routeResponse, request, {
      basePath: '',
      configHeaders: [],
      i18nConfig: null,
      requestContext: requestContextFromRequest(request),
    });
    return finalizeWorkerCacheabilityResponse(finalized, context);
  });
}

async function expectPointerRepresentation(response: Response, method: string, status: number) {
  const cacheControl = response.headers.get('Cache-Control')?.toLowerCase();
  expect(cacheControl?.split(/,\s*/u)).toContain('no-transform');
  expect(response.headers.get('ETag')).toBe(pointerEtag);
  if (method === 'HEAD' || status === 304) expect(response.body).toBeNull();
  await expect(response.text()).resolves.toBe(method === 'HEAD' || status === 304 ? '' : pointerBytes);
}

function expectNoSharedCache(response: Response) {
  expect(response.headers.get('Cache-Control')).toMatch(/no-store|private/u);
  expect(response.headers.get('CDN-Cache-Control')).toBeNull();
  expect(response.headers.get('Cloudflare-CDN-Cache-Control')).toBeNull();
  expect(response.headers.get('Cache-Tag')).toBeNull();
}

describe('vinext Cloudflare completed-response admission', () => {
  let previousAdapter = getCdnCacheAdapter();

  beforeEach(() => {
    previousAdapter = getCdnCacheAdapter();
    setCdnCacheAdapter(adapter);
  });

  afterEach(() => {
    setCdnCacheAdapter(previousAdapter);
  });

  it.each(['html', 'rsc'] as const)('admits complete static and finite ISR %s responses', async (representation) => {
    for (const revalidateSeconds of [Infinity, 300]) {
      const response = await renderPage({ representation, revalidateSeconds });

      expect(response.status).toBe(200);
      expect(response.headers.get('Cache-Control')).toContain('max-age=0, must-revalidate');
      expect(response.headers.get('Cloudflare-CDN-Cache-Control'))
        .toContain(`max-age=${revalidateSeconds === Infinity ? 31536000 : revalidateSeconds}`);
      expect(response.headers.get('Cache-Tag')?.split(',')).toEqual(pageTags.map(encodeCloudflareCacheTag));
      expect(response.headers.get('Content-Type'))
        .toContain(representation === 'rsc' ? 'text/x-component' : 'text/html');
      await expect(response.text()).resolves.toBe('route:complete');
    }
  });

  it('waits for the stream to finish before returning a cacheable response', async () => {
    let finish: (value: string) => void = () => {};
    const tail = new Promise<string>((resolve) => { finish = resolve; });
    let started: () => void = () => {};
    const rendering = new Promise<void>((resolve) => { started = resolve; });
    let delivered = false;
    const pending = renderPage({
      finishRender: () => {
        started();
        return tail;
      },
    }).then((response) => {
      delivered = true;
      return response;
    });

    await rendering;
    expect(delivered).toBe(false);
    finish('complete');
    const response = await pending;

    expect(response.headers.get('Cloudflare-CDN-Cache-Control')).toContain('max-age=31536000');
    await expect(response.text()).resolves.toBe('route:complete');
  });

  it('rejects dynamic request access discovered after the shell was streamed', async () => {
    const response = await renderPage({
      requestHeaders: { 'x-render-value': 'request-specific' },
      finishRender: async () => (await headers()).get('x-render-value') ?? '',
    });

    expect(response.status).toBe(200);
    expectNoSharedCache(response);
    await expect(response.text()).resolves.toBe('route:request-specific');
  });

  it('rejects an unkeyed content-negotiation variant', async () => {
    const response = await renderPage({
      responseHeaders: { Vary: 'Accept' },
    });

    expect(response.status).toBe(200);
    expectNoSharedCache(response);
    expect(response.headers.get('Vary')?.toLowerCase().split(/,\s*/u)).toContain('accept');
    await expect(response.text()).resolves.toBe('route:complete');
  });

  it.each([
    { method: 'GET', status: 200 },
    { method: 'HEAD', status: 200 },
    { method: 'GET', status: 304 },
  ])('preserves no-transform and strong pointer identity for $method $status under an explicit storage veto', async ({ method, status }) => {
    const response = await finalizeRouteHandler({
      method,
      status,
      headers: {
        'Cache-Control': 'no-store, No-Transform',
        'Cloudflare-CDN-Cache-Control': 'no-store',
        'Cache-Tag': 'registry-pointer',
      },
    });

    expect(response.status).toBe(status);
    expectNoSharedCache(response);
    await expectPointerRepresentation(response, method, status);
  });

  // Registry pointers and immutable search resources are the Route Handlers that author
  // no-transform. Admission keeps their browser policy while emitting the shared policy.
  it.each([
    { method: 'GET', status: 200, browser: 'public, max-age=0, must-revalidate, no-transform' },
    { method: 'HEAD', status: 200, browser: 'public, max-age=0, must-revalidate, no-transform' },
    { method: 'GET', status: 304, browser: 'public, max-age=0, must-revalidate, no-transform' },
    { method: 'GET', status: 200, browser: 'public, max-age=31536000, immutable, no-transform' },
  ])('admits an explicitly public Route Handler with $browser for $method $status', async ({ method, status, browser }) => {
    const response = await finalizeRouteHandler({
      method,
      status,
      headers: {
        'Cache-Control': browser,
        'Cloudflare-CDN-Cache-Control': 'public, s-maxage=60',
      },
    });

    expect(response.status).toBe(status);
    expect(response.headers.get('Cache-Control')).toBe(browser);
    expect(response.headers.get('Cloudflare-CDN-Cache-Control')).toContain('60');
    await expectPointerRepresentation(response, method, status);
  });

  it.each([
    ['Cache-Control', 'private, max-age=60'],
    ['Cache-Control', 'no-store'],
    ['CDN-Cache-Control', 'no-store'],
    ['Cloudflare-CDN-Cache-Control', 'no-store'],
    ['Set-Cookie', 'session=private; HttpOnly; Secure'],
  ])('rejects a final response veto from %s: %s', async (name, value) => {
    const response = await renderPage({ responseHeaders: { [name]: value } });

    expect(response.status).toBe(200);
    expectNoSharedCache(response);
    if (name === 'Set-Cookie') expect(response.headers.get(name)).toBe(value);
    await expect(response.text()).resolves.toBe('route:complete');
  });

  it.each([
    ['Next-Url', '/v53'],
    ['Next-Router-State-Tree', encodeURIComponent(JSON.stringify(['v53', {}]))],
    ['X-Vinext-Interception-Context', '/v53'],
    ['X-Vinext-Interception-Id', 'interception:modal-target'],
    ['X-Vinext-Mounted-Slots', 'slot:modal:/(route-modal)'],
    ['X-Vinext-RSC-State-Fingerprint', 'visible-route-state'],
  ])('keeps a contextual RSC response private for %s', async (name, value) => {
    const response = await renderPage({ requestHeaders: { [name]: value } });

    expect(response.status).toBe(200);
    expectNoSharedCache(response);
    await expect(response.text()).resolves.toBe('route:complete');
  });

  it('returns a private failure if the render stream errors before clean EOF', async () => {
    const response = await renderPage({
      finishRender: async () => { throw new Error('render stream failed'); },
    });

    expect(response.status).toBe(500);
    expectNoSharedCache(response);
    await expect(response.text()).resolves.toContain('failed during cacheability evaluation');
  });
});
