import 'server-only';

import { resolveRuntimeEnvironment } from '@daoyuan/schema/runtime-environment';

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

  const environment = resolveRuntimeEnvironment(env).environment;
  if (env.DAOYUAN_ENVIRONMENT !== undefined) {
    throw new Error('NEXT_PUBLIC_SITE_URL is required for the Cloudflare Wiki runtime.');
  }

  const vercelUrl = environment === 'production'
    ? configuredUrl(env.VERCEL_PROJECT_PRODUCTION_URL)
    : environment === 'preview'
      ? configuredUrl(env.VERCEL_BRANCH_URL)
        ?? configuredUrl(env.VERCEL_PROJECT_PRODUCTION_URL)
      : undefined;
  if (vercelUrl) return new URL(withScheme(vercelUrl));
  if (environment === 'production' || environment === 'preview') {
    throw new Error('A stable Wiki site URL is required.');
  }

  return new URL('https://daoyuan.invalid');
}
