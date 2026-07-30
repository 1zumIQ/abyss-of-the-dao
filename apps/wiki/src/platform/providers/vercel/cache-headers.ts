import 'server-only';

export const WIKI_MONITORING_CACHE_OPTIONS = Object.freeze({
  cdn: 'vercel' as const,
});

export function createWikiProviderCacheHeaders(
  cdnCacheControl: string,
  cacheTag?: string,
): Readonly<Record<string, string>> {
  return Object.freeze({
    'Vercel-CDN-Cache-Control': cdnCacheControl,
    ...(cacheTag === undefined ? {} : { 'Vercel-Cache-Tag': cacheTag }),
  });
}
