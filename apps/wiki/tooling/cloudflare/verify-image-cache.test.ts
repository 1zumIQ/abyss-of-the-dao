/** @vitest-environment node */

import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { encodeAuthSessionResponse } from '@daoyuan/auth/contracts';

import { imageCacheOptions, verifyImageCache } from './verify-image-cache';

const ORIGIN = 'https://wiki.example.com';
const IMAGE_URL = `${ORIGIN}/_next/image?url=%2F_daoyuan%2Fimage%2Fcharacters%2Fimages%2Fv1%2Ftest.image.0123456789.webp&w=640&q=75`;
const OPTIONS = imageCacheOptions({ origin: ORIGIN, imageUrl: IMAGE_URL });

function deployment(options: {
  imageHeaders?: HeadersInit;
  sessionHeaders?: HeadersInit;
  imageBody?: (request: Request) => string;
} = {}) {
  const requests: Request[] = [];
  return {
    requests,
    async fetch(request: Request) {
      requests.push(request);
      const url = new URL(request.url);
      const headers = new Headers({ 'CF-Ray': '0123456789abcdef-SJC' });
      if (url.pathname === '/api/auth/session') {
        headers.set('Cache-Control', 'private, no-store');
        new Headers(options.sessionHeaders).forEach((value, key) => headers.set(key, value));
        return Response.json(encodeAuthSessionResponse({
          authenticated: false,
          reason: request.headers.has('Cookie') ? 'session-invalid' : 'cookie-missing',
        }), { headers });
      }
      if (request.method !== 'GET' || url.searchParams.get('w') === '1' || url.searchParams.get('q') === '1') {
        headers.set('Cache-Control', 'no-store');
        if (request.method !== 'GET') headers.set('Allow', 'GET');
        return new Response(null, { status: request.method !== 'GET' ? 405 : 400, headers });
      }
      headers.set('Content-Type', 'image/webp');
      headers.set('Cache-Control', 'public, max-age=31536000, immutable');
      headers.set('CF-Cache-Status', 'DYNAMIC');
      headers.set('X-Wiki-Image-Cache', requests.length === 1 ? 'MISS' : 'HIT');
      new Headers(options.imageHeaders).forEach((value, key) => headers.set(key, value));
      return new Response(options.imageBody?.(request) ?? 'RIFF0000WEBPimage-bytes', { headers });
    },
  };
}

describe('deployed Wiki image cache verification', () => {
  it('requires an explicit HTTPS origin and its canonical public image variant', () => {
    expect(OPTIONS).toEqual({ origin: ORIGIN, imageUrl: IMAGE_URL });
    for (const imageUrl of [IMAGE_URL.replace('640', '639'), IMAGE_URL.replace('q=75', 'q=80'), IMAGE_URL.replace(ORIGIN, 'https://other.example.com')]) {
      // The usage message is the operator-facing contract; there is no code.
      expect(() => imageCacheOptions({ origin: ORIGIN, imageUrl })).toThrow('canonical public image URL');
    }
  });

  it('records real image cache status, public bytes and uncached anonymous auth without private response content', async () => {
    const target = deployment();
    const receipt = await verifyImageCache(OPTIONS, target.fetch);

    expect(receipt.verified).toBe(true);
    expect(receipt.observations[1]).toMatchObject({
      imageCacheStatus: 'HIT', cacheStatus: 'DYNAMIC', colo: 'SJC',
      bytes: 23, sha256: expect.stringMatching(/^[a-f0-9]{64}$/u),
    });
    expect(target.requests.slice(0, 3).map((request) => ({
      url: request.url, method: request.method, cache: request.headers.get('Cache-Control'),
    }))).toEqual(Array.from({ length: 3 }, () => ({ url: IMAGE_URL, method: 'GET', cache: null })));
    expect(JSON.stringify(receipt)).not.toContain('cache-verification-invalid');
    expect(JSON.stringify(receipt)).not.toContain('cookie-missing');
  });

  it('accepts the framework no-store policy after invalid credentials expire cookies', async () => {
    const target = deployment();
    const receipt = await verifyImageCache(OPTIONS, async (request) => {
      const response = await target.fetch(request);
      if (new URL(request.url).pathname === '/api/auth/session' && request.headers.has('Cookie')) {
        response.headers.set('Cache-Control', 'no-store, must-revalidate');
        response.headers.append('Set-Cookie', '__Host-daoyuan-session=; Path=/; Max-Age=0; Secure; HttpOnly');
      }
      return response;
    });

    expect(receipt.verified).toBe(true);
  });

  it('fails without credible native image hit evidence even if the page Response Store reports HIT', async () => {
    for (const imageCacheStatus of [null, 'MISS']) {
      const target = deployment({ imageHeaders: { 'X-Vinext-Cache': 'HIT', 'CF-Cache-Status': 'HIT', Age: '100' } });
      const receipt = await verifyImageCache(OPTIONS, async (request) => {
        const response = await target.fetch(request);
        response.headers.delete('X-Wiki-Image-Cache');
        if (imageCacheStatus) response.headers.set('X-Wiki-Image-Cache', imageCacheStatus);
        return response;
      });
      expect(receipt.verified).toBe(false);
      expect(receipt.error).toContain('Cache hit unverified');
    }
  });

  it('proves a warm entry from another deployment only by a first-request HIT with its bytes', async () => {
    const warmSha256 = createHash('sha256').update('RIFF0000WEBPimage-bytes').digest('hex');
    expect(() => imageCacheOptions({ origin: ORIGIN, imageUrl: IMAGE_URL, warmSha256: 'A'.repeat(64) }))
      .toThrow('warm image digest');
    const options = imageCacheOptions({ origin: ORIGIN, imageUrl: IMAGE_URL, warmSha256 });
    const warm = (request: Request) => deployment().fetch(request).then((response) => {
      if (response.headers.get('Content-Type') === 'image/webp') response.headers.set('X-Wiki-Image-Cache', 'HIT');
      return response;
    });

    const reused = await verifyImageCache(options, warm);
    expect(reused).toMatchObject({ verified: true, warmSha256 });
    expect(reused.observations[0]).toMatchObject({ imageCacheStatus: 'HIT', sha256: warmSha256 });

    // A refill misses once and hits afterwards, which the plain probe accepts.
    const refilled = await verifyImageCache(options, deployment().fetch);
    expect(refilled.error).toContain('first GET did not report X-Wiki-Image-Cache: HIT');
    const otherBytes = await verifyImageCache({ ...options, warmSha256: 'f'.repeat(64) }, warm);
    expect(otherBytes.error).toContain('other bytes than the warm digest');
  });

  it('rejects a run whose repeated image requests change Cloudflare POP', async () => {
    const target = deployment();
    const receipt = await verifyImageCache(OPTIONS, async (request) => {
      const response = await target.fetch(request);
      if (target.requests.length === 2) response.headers.set('CF-Ray', '0123456789abcdef-LAX');
      return response;
    });
    expect(receipt.verified).toBe(false);
    expect(receipt.error).toContain('same Cloudflare POP');
  });

  it('fails if public image bytes depend on credentials or auth is shared-cacheable', async () => {
    const changedImage = deployment({ imageBody: (request) => `RIFF0000WEBP${request.headers.has('Cookie') ? 'credential-dependent' : 'public'}` });
    expect((await verifyImageCache(OPTIONS, changedImage.fetch)).error).toContain('Image bytes changed');

    const sessionPolicies: HeadersInit[] = [
      { 'CF-Cache-Status': 'HIT' },
      { 'Cache-Control': 'public, no-store' },
      { 'Cache-Control': 'private, max-age=60' },
    ];
    for (const sessionHeaders of sessionPolicies) {
      const target = deployment({ sessionHeaders });
      expect((await verifyImageCache(OPTIONS, target.fetch)).error).toContain('session must remain no-store and uncached');
    }
  });
});
