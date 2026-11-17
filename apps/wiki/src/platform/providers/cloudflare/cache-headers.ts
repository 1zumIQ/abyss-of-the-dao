import 'server-only';
import { encodeCloudflareCacheTag } from '@vinext/cloudflare/cache/cdn-adapter.runtime';

export function createWikiProviderCacheHeaders(
  cdnCacheControl: string,
  cacheTag?: string,
): Readonly<Record<string, string>> {
  return Object.freeze({
    'Cloudflare-CDN-Cache-Control': cdnCacheControl,
    ...(cacheTag === undefined ? {} : { 'Cache-Tag': cacheTag }),
  });
}

export function encodeWikiProviderCacheTags(tags: readonly string[]): string {
  return tags.map(encodeCloudflareCacheTag).join(',');
}
