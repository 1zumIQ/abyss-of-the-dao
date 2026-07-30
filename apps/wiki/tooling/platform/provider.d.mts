export const WIKI_PLATFORM_PROVIDER_VARIABLE:
  'DAOYUAN_WIKI_PLATFORM_PROVIDER';

export type WikiPlatformProvider = 'cloudflare' | 'vercel';

export function resolveWikiPlatformProvider(
  environment: Readonly<Record<string, string | undefined>>,
): WikiPlatformProvider;
