// @vitest-environment node

import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import createResponseStoreCdnCacheAdapter from '@vinext/cloudflare/cache/response-store-cdn.runtime';
import { getCdnCacheAdapter, setCdnCacheAdapter } from 'vinext/shims/cdn-cache';
import { runCdnRoute } from '#test/vinext-cdn-admission';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createWorkshopAccessProxy } from '@/platform/access/proxy';
import { dynamic } from '@/app/workshop-static/registry/v1/current.json/route';
import { createWorkshopRegistryCurrentPointerHttpHandlers } from '@/app/workshop-static/registry/v1/current.json/_lib/handlers';
import type { WorkshopRegistryCurrentPointerStorePort } from '@daoyuan/blob/workshop';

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
const adapter = createResponseStoreCdnCacheAdapter({});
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
  const handlers = createWorkshopRegistryCurrentPointerHttpHandlers({
    environment,
    getPointerStore: () => ({ readFresh: read, createIfAbsent: async () => { throw new Error('read only'); }, compareAndSwap: async () => { throw new Error('read only'); } }),
  });
  return runCdnRoute(request, {
    middleware: { config, proxy: createWorkshopAccessProxy({ environment, readAccess: async () => ({ kind: 'unauthenticated' }) }) },
    handler: method === 'HEAD' ? handlers.head : handlers.get,
    dynamic,
  });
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

  it('keeps authoring behind the Cookie access gate', async () => {
    // Consumer preview authorization is tested with its own real handlers in
    // registry/_lib/cache-admission.test.ts; authoring keeps the proxy gate.
    const response = await requestPointer({ path: '/workshop/api/drafts' });
    expect(response.status).toBe(401); expectPrivate(response);
  });
});
