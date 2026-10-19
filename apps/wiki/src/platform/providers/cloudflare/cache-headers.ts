import 'server-only';

export function createWikiProviderCacheHeaders(
  cdnCacheControl: string,
  cacheTag?: string,
): Readonly<Record<string, string>> {
  return Object.freeze({
    'Cloudflare-CDN-Cache-Control': cdnCacheControl,
    ...(cacheTag === undefined ? {} : { 'Cache-Tag': cacheTag }),
  });
}
