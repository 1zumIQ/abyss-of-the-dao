// @vitest-environment node

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';
import { parse } from 'jsonc-parser';
import { Miniflare, Response as MiniflareResponse } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { applauseHttpResponseSchema } from '@daoyuan/applause/protocol';
import { buildCloudflareWikiImageUrl } from '@/platform/image';
import { buildCloudflareImageUrl } from '@daoyuan/ui/image/cloudflare';

const fromProjectRoot = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
const assetPath = '/characters/images/v1/fixture.image.0123456789.webp';
const imageUrl = `https://wiki.example${buildCloudflareWikiImageUrl(`/_daoyuan/image${assetPath}`, 640)}`;
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVQImWP4z8DwH4QZYAwAR8oH+Xm0fdIAAAAASUVORK5CYII=',
  'base64',
);

async function dispatchFixedWindowBatch(
  periodSeconds: 10 | 60,
  requests: readonly (() => Promise<MiniflareResponse>)[],
): Promise<MiniflareResponse[]> {
  const periodMilliseconds = periodSeconds * 1_000;
  const firstWindow = Math.floor(Date.now() / periodMilliseconds);
  const responses = await Promise.all(requests.map((request) => request()));
  const lastWindow = Math.floor(Date.now() / periodMilliseconds);
  const admissions = responses.filter((response) => response.status === 202);
  expect(admissions.length).toBeGreaterThan(0);
  expect(admissions.length).toBeLessThanOrEqual(lastWindow - firstWindow + 1);
  return responses;
}

// Miniflare exercises the production Worker and Images binding, but does not
// implement per-entrypoint Workers Cache. Cache HIT requires edge verification.
/** Asks for an image the Worker rejects and answers the reason it logs, which the runtime relays after the response. */
async function rejectionReason(runtime: Miniflare, url: string): Promise<unknown> {
  const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    const response = await runtime.dispatchFetch(url);
    expect(response.status).toBe(400);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await response.arrayBuffer();
    await vi.waitFor(() => { expect(output).toHaveBeenCalledOnce(); });
    return (JSON.parse(String(output.mock.calls[0]?.[0])) as { reason: unknown }).reason;
  } finally {
    output.mockRestore();
  }
}

describe('Wiki image worker runtime', () => {
  let runtime: Miniflare;
  let bundledFiles: string[] = [];
  let sourceStatus = 200;
  let sourceRequests: { url: string; cookie: string | null; authorization: string | null }[] = [];

  beforeAll(async () => {
    const fixture = fromProjectRoot('tooling/build/platform/wiki-image-worker-fixture.ts');
    const bundle = await build({
      entryPoints: [fromProjectRoot('src/app/cloudflare-worker.ts')],
      bundle: true,
      write: false,
      metafile: true,
      format: 'esm',
      platform: 'browser',
      conditions: ['cloudflare'],
      external: ['cloudflare:workers', 'node:*'],
      alias: {
        '@': fromProjectRoot('src'),
        'vinext/server/fetch-handler': fixture,
        'server-only': fixture,
      },
    });
    bundledFiles = Object.keys(bundle.metafile.inputs);
    runtime = new Miniflare({
      cf: false,
      telemetry: { enabled: false },
      workers: [{
        config: {
          name: 'wiki-image-worker-test',
          compatibilityDate: '2026-10-12',
          compatibilityFlags: ['nodejs_compat'],
          manifest: {
            mainModule: 'worker.mjs',
            modules: { 'worker.mjs': { type: 'esm', contents: bundle.outputFiles[0]!.text } },
          },
          env: {
            DAOYUAN_ASSET_ORIGIN: { type: 'json', value: 'https://assets.example' },
            DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: { type: 'json', value: 'https://workshop-assets.example' },
            IMAGES: { type: 'images', dev: { remote: false } },
            APPLAUSE_WRITE_RATE_LIMITER: {
              type: 'rate-limit', namespace: '1', simple: { limit: 1, period: 10 },
            },
            APPLAUSE_READ_RATE_LIMITER: {
              type: 'rate-limit', namespace: '2', simple: { limit: 1, period: 10 },
            },
            SHARE_IMAGE_RATE_LIMITER: {
              type: 'rate-limit', namespace: '3', simple: { limit: 1, period: 10 },
            },
            SHARE_CREATE_RATE_LIMITER: {
              type: 'rate-limit', namespace: '4', simple: { limit: 1, period: 60 },
            },
          },
          exports: { WikiImageBinding: { type: 'worker' } },
        },
        dev: {
          outboundService: {
            type: 'fetcher',
            handler(request) {
              sourceRequests.push({
                url: request.url,
                cookie: request.headers.get('Cookie'),
                authorization: request.headers.get('Authorization'),
              });
              return new MiniflareResponse(sourceStatus === 200 ? png : null, {
                status: sourceStatus,
                headers: { 'Content-Type': 'image/png' },
              });
            },
          },
        },
      }],
    });
    await runtime.ready;
  });

  beforeEach(() => {
    sourceRequests = [];
    sourceStatus = 200;
  });
  afterAll(async () => { await runtime?.dispose(); });

  // Every isolate evaluates the entry's closure before its first request.
  it('starts without the Applause store and Auth clients', () => {
    expect(bundledFiles.filter((file) => /node_modules\/(?:@upstash|jose)\//u.test(file))).toEqual([]);
  });

  it('meters Applause before the framework and shares the read bucket across routes and methods', async () => {
    const request = (suffix: string, method: string, ip = '192.0.2.10') => runtime.dispatchFetch(
      `https://wiki.example/api/v1/characters/applause${suffix}`,
      { method, headers: { 'CF-Connecting-IP': ip } },
    );

    // Miniflare aligns fixed windows to the wall clock. This batch may cross a
    // boundary, so bound admissions by the number of windows it actually spans
    // instead of requiring two adjacent requests to use the same window.
    const readResponses = await dispatchFixedWindowBatch(10, [
      () => request('/quota/?characterIds=1', 'GET'),
      () => request('/rankings/weekly/', 'GET'),
      () => request('/rankings', 'GET'),
      () => request('/quota/?characterIds=1', 'HEAD'),
      () => request('/rankings/weekly/', 'HEAD'),
      () => request('/rankings', 'HEAD'),
    ]);
    const reads = readResponses.slice(0, 3);
    const heads = readResponses.slice(3);

    const head = heads.find((response) => response.status === 429);
    expect(head!.headers.get('retry-after')).toBe('10');
    expect(await head!.text()).toBe('');
    const read = reads.find((response) => response.status === 429);
    expect(applauseHttpResponseSchema.parse(await read!.json())).toMatchObject({
      data: { error: { code: 'RATE_LIMITED', retryAfterSeconds: 10 } },
    });
    expect((await request('/rankings', 'GET', '192.0.2.11')).status).toBe(202);

    const writes = await dispatchFixedWindowBatch(10, [
      () => request('/', 'POST'),
      () => request('', 'POST'),
      () => request('/', 'POST'),
    ]);
    const write = writes.find((response) => response.status === 429);
    expect(write!.headers.get('cache-control')).toBe('no-store');
    expect(write!.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
    for (const [suffix, method] of [
      ['/rankings/future', 'GET'],
      ['/rankings', 'POST'],
      ['', 'GET'],
    ] as const) expect((await request(suffix, method)).status).toBe(202);
  });

  it('meters share images and share creation before the framework', async () => {
    const request = (
      path: string,
      method: string,
      ip = '192.0.2.20',
      extra: Record<string, string> = {},
    ) => runtime.dispatchFetch(
      `https://wiki.example${path}`,
      { method, headers: { 'CF-Connecting-IP': ip, ...extra } },
    );

    const imageResponses = await dispatchFixedWindowBatch(10, [
      () => request('/api/og?name=a&version=v51', 'GET'),
      () => request('/api/og/?expired=1', 'GET'),
      () => request('/api/og?share=fixture', 'GET'),
      () => request('/api/og?name=a&version=v51', 'HEAD'),
      () => request('/api/og/?expired=1', 'HEAD'),
      () => request('/api/og?share=fixture', 'HEAD'),
    ]);
    const imageHeads = imageResponses.slice(3);
    const head = imageHeads.find((response) => response.status === 429);
    expect(head!.headers.get('retry-after')).toBe('10');
    expect(await head!.text()).toBe('');
    expect(head!.headers.get('cache-control')).toBe('no-store');
    expect(head!.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
    expect((await request('/api/og?name=a&version=v51', 'GET', '192.0.2.21')).status).toBe(202);

    const createResponses = await dispatchFixedWindowBatch(60, [
      () => request('/v53', 'POST', '192.0.2.20', { 'x-rsc-action': 'share' }),
      () => request('/v53', 'POST', '192.0.2.20', { 'x-rsc-action': 'share' }),
      () => request('/v53', 'POST', '192.0.2.20', { 'x-rsc-action': 'share' }),
      () => request('/v53', 'POST', '192.0.2.20', { 'next-action': 'share' }),
      () => request('/v53', 'POST', '192.0.2.20', { 'next-action': 'share' }),
      () => request('/v53', 'POST', '192.0.2.20', { 'next-action': 'share' }),
    ]);
    const xRscCreates = createResponses.slice(0, 3);
    const nextCreates = createResponses.slice(3);
    expect(xRscCreates.some((response) => response.status === 429)).toBe(true);
    const create = nextCreates.find((response) => response.status === 429);
    expect(create!.headers.get('retry-after')).toBe('60');
    for (const [path, method, extra] of [
      ['/v53', 'POST', {}],
      ['/api/og/extra', 'GET', {}],
      ['/v53', 'GET', { 'x-rsc-action': 'share' }],
    ] as const) expect((await request(path, method, '192.0.2.20', extra)).status).toBe(202);
  });

  it('keeps gateway checks outside the cached image and Response Store entrypoints', () => {
    const config: unknown = parse(readFileSync(fromProjectRoot('wrangler.jsonc'), 'utf8'));
    // Both environments share cached entries across versions; the switch is Worker-wide.
    expect(config).toMatchObject({
      cache: { enabled: true, cross_version_cache: true },
      exports: {
        default: { type: 'worker', cache: { enabled: false } },
        ResponseStoreBinding: { type: 'worker', cache: { enabled: true } },
        WikiImageBinding: { type: 'worker', cache: { enabled: true } },
      },
    });
    // Preview inherits the top-level block; an override would split the environments.
    expect(config).not.toHaveProperty('env.preview.cache');
  });

  it('runs the production named entrypoint and local Images binding for a public image', async () => {
    const response = await runtime.dispatchFetch(imageUrl, {
      headers: {
        Cookie: '__Host-daoyuan-session=private',
        Authorization: 'Bearer private',
        'If-None-Match': '"client-condition"',
        Range: 'bytes=0-1',
      },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('image/webp');
    expect(response.headers.get('Cache-Control')).toContain('immutable');
    expect(response.headers.get('Set-Cookie')).toBeNull();
    const output = Buffer.from(await response.arrayBuffer());
    expect(output.subarray(0, 4).toString()).toBe('RIFF');
    expect(output.subarray(8, 12).toString()).toBe('WEBP');
    expect(sourceRequests).toEqual([{
      url: `https://assets.example${assetPath}`,
      cookie: null,
      authorization: null,
    }]);
  });

  it.each([
    ['release-keyed', `packages/01900000-0000-7000-8000-000000000001/releases/1.0.0/assets/${'a'.repeat(64)}.webp`],
    ['package-shared', `packages/01900000-0000-7000-8000-000000000001/assets/${'a'.repeat(64)}.webp`],
  ])('optimizes %s published Workshop covers through the existing anonymous image entry', async (_layout, pathname) => {
    const url = `https://wiki.example${buildCloudflareImageUrl(`/_daoyuan/image/${pathname}`, 384)}`;
    const response = await runtime.dispatchFetch(url, { headers: { Cookie: 'private=session', Authorization: 'Bearer private' } });
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('image/webp');
    expect(response.headers.get('Cache-Control')).toContain('immutable');
    const output = Buffer.from(await response.arrayBuffer());
    expect(output.subarray(8, 12).toString()).toBe('WEBP');
    expect(sourceRequests).toEqual([{ url: `https://workshop-assets.example/${pathname}`, cookie: null, authorization: null }]);

    sourceRequests = [];
    const invalid = new URL(url);
    invalid.searchParams.set('url', `/_daoyuan/image/packages/01900000-0000-7000-8000-000000000001/drafts/private/assets/${'a'.repeat(64)}.webp`);
    expect(await rejectionReason(runtime, invalid.href)).toBe('source');
    expect(sourceRequests).toEqual([]);
  });

  it('keeps method and canonical URL rejection ahead of image work after a successful request', async () => {
    await (await runtime.dispatchFetch(imageUrl)).arrayBuffer();
    sourceRequests = [];
    for (const method of ['HEAD', 'POST']) {
      const response = await runtime.dispatchFetch(imageUrl, { method });
      expect(response.status).toBe(405);
      expect(response.headers.get('Allow')).toBe('GET');
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      await response.arrayBuffer();
    }
    expect(await rejectionReason(runtime, `${imageUrl}&w=640`)).toBe('parameters');
    expect(sourceRequests).toEqual([]);
  });

  it('preserves an uncacheable 404 when the source image is missing', async () => {
    sourceStatus = 404;
    const response = await runtime.dispatchFetch(imageUrl);
    expect(response.status).toBe(404);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
    expect(await response.text()).toContain('Image source unavailable');
  });

  it.each([
    '/api/auth/session',
    '/admin/protected',
    '/_next/image?url=https%3A%2F%2Fexternal.example%2Fimage.png&w=640&q=75',
  ])('forwards %s and its original authentication headers to the framework', async (path) => {
    const url = `https://wiki.example${path}`;
    const response = await runtime.dispatchFetch(url, {
      headers: {
        Cookie: '__Host-daoyuan-session=private',
        Authorization: 'Bearer private',
        'If-None-Match': '"private-condition"',
      },
    });
    expect(response.status).toBe(202);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Set-Cookie')).toContain('fixture-session=renewed');
    expect(await response.json()).toEqual({
      url,
      method: 'GET',
      cookie: '__Host-daoyuan-session=private',
      authorization: 'Bearer private',
      condition: '"private-condition"',
    });
    expect(sourceRequests).toEqual([]);
  });
});
