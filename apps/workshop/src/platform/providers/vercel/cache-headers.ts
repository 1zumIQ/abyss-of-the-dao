import 'server-only';

export const WORKSHOP_CDN_PROVIDER = 'vercel' as const;

export function createWorkshopProviderCacheHeaders(
  cdnCacheControl: string,
  cacheTag?: string,
): Readonly<Record<string, string>> {
  return Object.freeze({
    'Vercel-CDN-Cache-Control': cdnCacheControl,
    ...(cacheTag === undefined ? {} : { 'Vercel-Cache-Tag': cacheTag }),
  });
}
