import 'server-only';

export function createWikiProviderCacheHeaders(
  cdnCacheControl: string,
  cacheTag?: string,
): Readonly<Record<string, string>> {
  return Object.freeze({
    'Vercel-CDN-Cache-Control': cdnCacheControl,
    ...(cacheTag === undefined ? {} : { 'Vercel-Cache-Tag': cacheTag }),
  });
}

export function encodeWikiProviderCacheTags(tags: readonly string[]): string {
  return tags.join(',');
}
