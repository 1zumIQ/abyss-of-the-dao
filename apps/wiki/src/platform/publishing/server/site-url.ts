import 'server-only';

function configuredUrl(value: string | undefined): string | undefined {
  return value?.trim() || undefined;
}

function withScheme(value: string): string {
  return value.startsWith('http://') || value.startsWith('https://') ? value : `https://${value}`;
}

export function resolveMetadataBaseUrl(
  env: Readonly<Record<string, string | undefined>> = process.env,
): URL {
  const explicitSiteUrl = configuredUrl(env.NEXT_PUBLIC_SITE_URL);
  if (explicitSiteUrl) return new URL(withScheme(explicitSiteUrl));

  if (env.DAOYUAN_ENVIRONMENT !== undefined) {
    throw new Error('NEXT_PUBLIC_SITE_URL is required for the Cloudflare Wiki runtime.');
  }

  return new URL('https://daoyuan.invalid');
}
