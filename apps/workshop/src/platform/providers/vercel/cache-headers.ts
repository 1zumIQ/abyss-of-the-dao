import 'server-only';

export function createWorkshopProviderCacheHeaders(
  cdnCacheControl: string,
  cacheTag?: string,
): Readonly<Record<string, string>> {
  return Object.freeze({
    'Vercel-CDN-Cache-Control': cdnCacheControl,
    ...(cacheTag === undefined ? {} : { 'Vercel-Cache-Tag': cacheTag }),
  });
}
