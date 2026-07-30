import 'server-only';

export const WIKI_MONITORING_CACHE_OPTIONS = Object.freeze({
  cdn: 'cloudflare' as const,
});

export function createWikiProviderCacheHeaders(
  cdnCacheControl: string,
  cacheTag?: string,
): Readonly<Record<string, string>> {
  return Object.freeze({
    'Cloudflare-CDN-Cache-Control': cdnCacheControl,
    ...(cacheTag === undefined ? {} : { 'Cache-Tag': cacheTag }),
  });
}
