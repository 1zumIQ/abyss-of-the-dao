export const PUBLIC_METADATA_DISCOVERY_PATHS: readonly [
  '/robots.txt',
  '/sitemap.xml',
];
export const PUBLIC_DISCOVERY_BROWSER_CACHE_CONTROL: 'public, max-age=0, must-revalidate';
export const PUBLIC_DISCOVERY_CDN_CACHE_CONTROL: 'public, s-maxage=3600';

export function createPublicMetadataDiscoveryHeaderRules(
  platformProvider: 'cloudflare' | 'vercel',
): Array<{
  source: typeof PUBLIC_METADATA_DISCOVERY_PATHS[number];
  headers: Array<{ key: string; value: string }>;
}>;
