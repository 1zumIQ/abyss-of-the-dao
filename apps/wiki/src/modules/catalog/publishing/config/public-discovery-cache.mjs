export const PUBLIC_METADATA_DISCOVERY_PATHS = Object.freeze([
  '/robots.txt',
  '/sitemap.xml',
]);
export const PUBLIC_DISCOVERY_BROWSER_CACHE_CONTROL = 'public, max-age=0, must-revalidate';
export const PUBLIC_DISCOVERY_CDN_CACHE_CONTROL = 'public, s-maxage=3600';

/**
 * @param {'cloudflare' | 'vercel'} platformProvider
 */
export function createPublicMetadataDiscoveryHeaderRules(platformProvider) {
  const cdnCacheControlHeader = platformProvider === 'cloudflare'
    ? 'Cloudflare-CDN-Cache-Control'
    : 'Vercel-CDN-Cache-Control';

  return PUBLIC_METADATA_DISCOVERY_PATHS.map((source) => ({
    source,
    headers: [
      {
        key: 'Cache-Control',
        value: PUBLIC_DISCOVERY_BROWSER_CACHE_CONTROL,
      },
      {
        key: cdnCacheControlHeader,
        value: PUBLIC_DISCOVERY_CDN_CACHE_CONTROL,
      },
    ],
  }));
}
