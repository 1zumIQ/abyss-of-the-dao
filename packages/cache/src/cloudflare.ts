import 'server-only';

import type { RuntimeCache } from '@daoyuan/cache/contracts';

function defaultCache(): Cache {
  return (caches as CacheStorage & Readonly<{ default: Cache }>).default;
}

/** The App supplies its key origin; each operation uses the current request's cache. */
export function createCloudflareRuntimeCache(keyOrigin: string): RuntimeCache {
  function cacheRequest(key: string): Request {
    return new Request(`${keyOrigin}/${encodeURIComponent(key)}`);
  }

  return {
    async get(key) {
      const response = await defaultCache().match(cacheRequest(key));
      // Business owners validate the returned JSON with their complete schemas.
      const value: unknown = response ? await response.json() : undefined;
      return value;
    },

    async set(key, value, options) {
      const { ttl, tags } = options;
      if (!Number.isSafeInteger(ttl) || ttl <= 0) {
        throw new TypeError('Runtime cache TTL must be a positive integer');
      }
      const headers = new Headers({
        'Cache-Control': `public, max-age=${ttl}`,
        'Content-Type': 'application/json; charset=utf-8',
      });
      if (tags?.length) headers.set('Cache-Tag', tags.join(','));
      await defaultCache().put(
        cacheRequest(key),
        new Response(JSON.stringify(value), { headers }),
      );
    },
  };
}
