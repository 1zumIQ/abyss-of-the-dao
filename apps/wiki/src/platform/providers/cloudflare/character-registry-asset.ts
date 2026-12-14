import 'server-only';

import { wikiResponseHeaders } from '../response-headers';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

/**
 * Serve the public character registry with the CORS contract the asset
 * infrastructure would otherwise drop: Workers Static Assets serve
 * `dist/client` files directly, so `next.config.mjs` headers() never
 * applies to them. This Worker entry point therefore adds the headers
 * `next.config.mjs` declares for the path.
 */
const CHARACTER_REGISTRY_PATH = '/applause-character-registry.json';

const CHARACTER_REGISTRY_HEADERS = Object.freeze({
  'Access-Control-Allow-Origin': '*',
  'Cache-Control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=86400',
  'X-Content-Type-Options': 'nosniff',
});

type AssetFetcher = Readonly<{
  fetch(request: Request): Promise<Response>;
}>;

export function serveCharacterRegistryAsset(
  request: Request,
  assets: AssetFetcher,
): Promise<Response | null> {
  return runPromise(Effect.gen(function* () {
    const pathname = new URL(request.url).pathname;
    if (pathname !== CHARACTER_REGISTRY_PATH) return null;
    if (request.method !== 'GET' && request.method !== 'HEAD') return null;

    const response = yield* portStep(() => assets.fetch(request));
    const headers = wikiResponseHeaders(response.headers);
    for (const [key, value] of Object.entries(CHARACTER_REGISTRY_HEADERS)) {
      headers.set(key, value);
    }
    if (!response.ok && response.status !== 304) headers.set('Cache-Control', 'no-store');
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }));
}
