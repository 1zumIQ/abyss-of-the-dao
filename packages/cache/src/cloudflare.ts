import 'server-only';

import * as Effect from 'effect/Effect';

import type { RuntimeCache } from '@daoyuan/cache/contracts';
import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

function defaultCache(): Cache {
  return (caches as CacheStorage & Readonly<{ default: Cache }>).default;
}

/** The App supplies its key origin; each operation uses the current request's cache. */
export function createCloudflareRuntimeCache(keyOrigin: string): RuntimeCache {
  function cacheRequest(key: string): Request {
    return new Request(`${keyOrigin}/${encodeURIComponent(key)}`);
  }

  return {
    get: promiseFunction(Effect.fn('cache.read-runtime')(function* (key: string) {
      const response = yield* portStep(() => defaultCache().match(cacheRequest(key)));
      // Business owners validate the returned JSON with their complete schemas.
      const value: unknown = response ? yield* portStep(() => response.json()) : undefined;
      return value;
    })),

    set: promiseFunction(Effect.fn('cache.write-runtime')(function* (
      key: string,
      value: unknown,
      { ttl, tags }: Parameters<RuntimeCache['set']>[2],
    ) {
      if (!Number.isSafeInteger(ttl) || ttl <= 0) {
        return yield* Effect.fail(new TypeError('Runtime cache TTL must be a positive integer'));
      }
      const headers = new Headers({
        'Cache-Control': `public, max-age=${ttl}`,
        'Content-Type': 'application/json; charset=utf-8',
      });
      if (tags?.length) headers.set('Cache-Tag', tags.join(','));
      yield* portStep(() => defaultCache().put(
        cacheRequest(key),
        new Response(JSON.stringify(value), { headers }),
      ));
    })),
  };
}
