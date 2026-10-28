import 'server-only';

import { encodeCloudflareCacheTag } from '@vinext/cloudflare/cache/cdn-adapter.runtime';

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
