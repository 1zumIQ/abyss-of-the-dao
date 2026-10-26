import 'server-only';

import { normalizeOrigin } from '@daoyuan/http/origins';

export const WIKI_TRUSTED_CLIENT_IP_HEADER = 'x-vercel-forwarded-for';

export function resolveProviderRequestOrigin(
  host: string,
  env: Readonly<Record<string, string | undefined>>,
): string | null {
  if (host !== 'vercel.com' && host !== 'www.vercel.com') return null;
  const vercelUrl = env.VERCEL_ENV === 'production'
    ? env.VERCEL_PROJECT_PRODUCTION_URL || env.VERCEL_URL
    : env.VERCEL_BRANCH_URL
      || env.VERCEL_URL
      || env.VERCEL_PROJECT_PRODUCTION_URL;
  return vercelUrl ? `https://${vercelUrl}` : null;
}

export function readProviderDeploymentOrigins(
  env: Readonly<Record<string, string | undefined>>,
): readonly string[] {
  const origins: string[] = [];
  for (const key of [
    'VERCEL_PROJECT_PRODUCTION_URL',
    'VERCEL_BRANCH_URL',
    'VERCEL_URL',
  ] as const) {
    const raw = env[key]?.trim();
    if (!raw) continue;
    const withScheme = raw.startsWith('http://') || raw.startsWith('https://')
      ? raw
      : `https://${raw}`;
    const origin = normalizeOrigin(withScheme);
    if (origin) origins.push(origin);
  }
  return origins;
}
