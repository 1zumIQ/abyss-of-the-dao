import 'server-only';

import { encodeCloudflareCacheTag } from '@vinext/cloudflare/cache/cdn-adapter.runtime';

export const WORKSHOP_CDN_PROVIDER = 'cloudflare' as const;

export function createWorkshopProviderCacheHeaders(
  cdnCacheControl: string,
  cacheTag?: string,
): Readonly<Record<string, string>> {
  return Object.freeze({
    'Cloudflare-CDN-Cache-Control': cdnCacheControl,
    ...(cacheTag === undefined ? {} : { 'Cache-Tag': encodeCloudflareCacheTag(cacheTag) }),
  });
}
