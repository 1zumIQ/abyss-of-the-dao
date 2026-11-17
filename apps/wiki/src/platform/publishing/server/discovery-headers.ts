import 'server-only';

import {
  PUBLIC_DISCOVERY_BROWSER_CACHE_CONTROL,
  PUBLIC_DISCOVERY_CDN_CACHE_CONTROL,
} from '#publishing/public-discovery-cache';
import { createWikiProviderCacheHeaders, encodeWikiProviderCacheTags } from '#wiki/provider/cache-headers';

/** Browser and CDN cache headers of Wiki's public discovery documents. */
export function publicDiscoveryCacheHeaders(tags: readonly string[]): Readonly<Record<string, string>> {
  return {
    'Cache-Control': PUBLIC_DISCOVERY_BROWSER_CACHE_CONTROL,
    ...createWikiProviderCacheHeaders(PUBLIC_DISCOVERY_CDN_CACHE_CONTROL, encodeWikiProviderCacheTags(tags)),
  };
}
