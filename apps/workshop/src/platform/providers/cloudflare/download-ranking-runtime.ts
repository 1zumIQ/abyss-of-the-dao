import 'server-only';

import type {
  DownloadRankingRuntimeCacheBoundary,
} from '@/modules/registry/server/download-rankings';

const CACHE_KEY_ORIGIN = 'https://workshop-runtime-cache.daoyuan.invalid';

function cacheRequest(key: string): Request {
  return new Request(`${CACHE_KEY_ORIGIN}/${encodeURIComponent(key)}`);
}

function defaultCache(): Cache {
  return (caches as CacheStorage & Readonly<{ default: Cache }>).default;
}

const cache: DownloadRankingRuntimeCacheBoundary = Object.freeze({
  async get(key) {
    const response = await defaultCache().match(cacheRequest(key));
    if (!response) return undefined;
    // The owner decodes unknown with its complete versioned domain schema.
    // A generic JSON walk here would repeat that work for the whole ranking.
    return await response.json() as unknown;
  },

  async set(key, value, options) {
    const ttl = options?.ttl;
    if (!Number.isSafeInteger(ttl) || (ttl ?? 0) <= 0) {
      throw new TypeError('Runtime cache TTL must be a positive integer');
    }
    const headers = new Headers({
      'Cache-Control': `public, max-age=${ttl}`,
      'Content-Type': 'application/json; charset=utf-8',
    });
    if (options?.tags?.length) {
      headers.set('Cache-Tag', options.tags.join(','));
    }
    await defaultCache().put(
      cacheRequest(key),
      new Response(JSON.stringify(value), { headers }),
    );
  },
});

export function createWorkshopDownloadRankingRuntimeCache():
DownloadRankingRuntimeCacheBoundary {
  return cache;
}
