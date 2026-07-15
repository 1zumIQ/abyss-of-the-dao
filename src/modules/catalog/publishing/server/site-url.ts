import 'server-only';

function configuredUrl(value: string | undefined): string | undefined {
  return value?.trim() || undefined;
}

function withScheme(value: string): string {
  return value.startsWith('http://') || value.startsWith('https://') ? value : `https://${value}`;
}

export function resolveMetadataBaseUrl(): URL {
  const rawUrl = configuredUrl(process.env.NEXT_PUBLIC_SITE_URL)
    ?? (process.env.VERCEL_ENV === 'production'
      ? configuredUrl(process.env.VERCEL_PROJECT_PRODUCTION_URL) ?? configuredUrl(process.env.VERCEL_URL)
      : configuredUrl(process.env.VERCEL_BRANCH_URL) ?? configuredUrl(process.env.VERCEL_URL) ?? configuredUrl(process.env.VERCEL_PROJECT_PRODUCTION_URL))
    ?? 'https://daoyuan.vercel.app';

  return new URL(withScheme(rawUrl));
}
