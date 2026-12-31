import { afterEach, describe, expect, it, vi } from 'vitest';

import { createCloudflareRuntimeCache } from '@daoyuan/cache/cloudflare';
import { readFailureSpans } from '@daoyuan/effect-kit/failure-run';

afterEach(() => vi.unstubAllGlobals());

describe('Cloudflare runtime cache', () => {
  it('round-trips JSON across instances with scoped, escaped keys and expiry metadata', async () => {
    const stored = new Map<string, Response>();
    vi.stubGlobal('caches', {
      default: {
        match: async (request: Request) => stored.get(request.url)?.clone(),
        put: async (request: Request, response: Response) => { stored.set(request.url, response); },
      },
    });
    const origin = 'https://wiki-runtime-cache.daoyuan.invalid';
    const cache = createCloudflareRuntimeCache(origin);
    const key = 'rankings:preview/角色?week=2026-W28#full';
    const value = { schemaVersion: 1, data: { counts: [1, 2, 3] } };

    await expect(cache.get(key)).resolves.toBeUndefined();
    await cache.set(key, value, { ttl: 11, tags: ['rankings', 'rankings:weekly'] });

    const otherInstance = createCloudflareRuntimeCache(origin);
    await expect(otherInstance.get(key)).resolves.toEqual(value);
    await expect(otherInstance.get(encodeURIComponent(key))).resolves.toBeUndefined();
    await expect(createCloudflareRuntimeCache('https://workshop-runtime-cache.daoyuan.invalid').get(key))
      .resolves.toBeUndefined();

    const response = stored.get(`${origin}/${encodeURIComponent(key)}`);
    expect(response?.headers.get('Cache-Control')).toBe('public, max-age=11');
    expect(response?.headers.get('Cache-Tag')).toBe('rankings,rankings:weekly');
    expect(response?.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
  });

  it('rejects a nonpositive TTL before writing to storage', async () => {
    const cache = createCloudflareRuntimeCache('https://runtime-cache.daoyuan.invalid');
    await expect(cache.set('key', {}, { ttl: 0 })).rejects.toThrow('TTL');
  });

  it('leaves malformed JSON and storage failures to the caller failure policy', async () => {
    vi.stubGlobal('caches', {
      default: {
        match: async () => new Response('invalid JSON'),
        put: async () => { throw new Error('cache write failed'); },
      },
    });
    const cache = createCloudflareRuntimeCache('https://runtime-cache.daoyuan.invalid');
    const [read, write] = await Promise.all([
      cache.get('key').catch((error: unknown) => error),
      cache.set('key', {}, { ttl: 11 }).catch((error: unknown) => error),
    ]);
    expect(read).toBeInstanceOf(SyntaxError);
    expect(readFailureSpans(read)).toEqual(['cache.read-runtime']);
    expect(write).toMatchObject({ message: 'cache write failed' });
    expect(readFailureSpans(write)).toEqual(['cache.write-runtime']);
  });
});
