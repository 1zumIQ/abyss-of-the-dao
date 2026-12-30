import 'server-only';

import { encodeCloudflareCacheTag } from '@vinext/cloudflare/cache/cdn-adapter.runtime';

// The page finalizer collects these request tags after rendering HTML and RSC.
// Its adapter encodes them for Cloudflare, just as we do for HTTP responses below.
export { addCollectedRequestTags as tagWorkshopPage } from 'vinext/shims/fetch-cache-state';

export function createWorkshopProviderCacheHeaders(
  cdnCacheControl: string,
  cacheTag?: string | readonly string[],
): Readonly<Record<string, string>> {
  const tags = typeof cacheTag === 'string' ? [cacheTag] : cacheTag;
  return Object.freeze({
    'Cloudflare-CDN-Cache-Control': cdnCacheControl,
    ...(tags?.length ? { 'Cache-Tag': tags.map(encodeCloudflareCacheTag).join(',') } : {}),
  });
}
