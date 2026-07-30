export const WIKI_PLATFORM_PROVIDER_VARIABLE =
  'DAOYUAN_WIKI_PLATFORM_PROVIDER';

export function resolveWikiPlatformProvider(environment) {
  const provider = environment[WIKI_PLATFORM_PROVIDER_VARIABLE];
  if (provider === 'cloudflare' || provider === 'vercel') return provider;
  throw new Error(
    `Invalid Wiki platform selection: ${WIKI_PLATFORM_PROVIDER_VARIABLE}`,
  );
}
