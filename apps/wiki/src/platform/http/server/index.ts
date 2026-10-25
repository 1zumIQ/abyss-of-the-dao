import 'server-only';

import {
  evaluateBrowserWriteOrigin,
  type BrowserWriteAttestationResult,
} from '@daoyuan/http/browser-write';
import { normalizeOrigin, parseOriginList } from '@daoyuan/http/origins';
import {
  readProviderDeploymentOrigins,
  resolveProviderRequestOrigin,
} from '#wiki/provider/request-identity';

export function getRequestUrl(request: Request): URL {
  return new URL(request.url);
}

export type HttpHeaderReader = {
  get(name: string): string | null;
};

export type BrowserWriteAttestationOptions = {
  env?: Record<string, string | undefined>;
  additionalAllowedOrigins?: readonly string[];
};

type RequestOriginOptions = {
  fallbackUrl: string | URL;
  env?: Record<string, string | undefined>;
};

export function getRequestOrigin(request: Request): string {
  return getRequestHeadersOrigin(request.headers, {
    fallbackUrl: getRequestUrl(request),
  });
}

export function getRequestHeadersOrigin(
  headers: HttpHeaderReader,
  {
    fallbackUrl,
    env = process.env,
  }: RequestOriginOptions,
): string {
  const fallback = typeof fallbackUrl === 'string' ? new URL(fallbackUrl) : fallbackUrl;
  const host = firstHeaderValue(headers.get('x-forwarded-host'))
    ?? headers.get('host')
    ?? fallback.host;

  const providerOrigin = resolveProviderRequestOrigin(host, env);
  if (providerOrigin) return providerOrigin;

  const protocol = firstHeaderValue(headers.get('x-forwarded-proto'))
    ?? fallback.protocol.replace(/:$/u, '');
  return `${protocol}://${host}`;
}

/**
 * Origins allowed by the shared Wiki write policy. Domain-owned endpoints may
 * add their own explicitly scoped origins without widening every consumer.
 */
export function getBrowserWriteAllowedOrigins(
  request: Request,
  {
    env = process.env,
    additionalAllowedOrigins = [],
  }: BrowserWriteAttestationOptions = {},
): ReadonlySet<string> {
  const origins = new Set<string>();

  const selfOrigin = normalizeOrigin(getRequestOrigin(request));
  if (selfOrigin) origins.add(selfOrigin);

  for (const value of additionalAllowedOrigins) {
    const origin = normalizeOrigin(value);
    if (origin) origins.add(origin);
  }

  for (const key of [
    'NEXT_PUBLIC_SITE_URL',
    'NEXT_PUBLIC_CANONICAL_ORIGIN',
  ] as const) {
    const origin = normalizeOrigin(env[key]);
    if (origin) origins.add(origin);
  }

  for (const origin of parseOriginList(env.NEXT_PUBLIC_LEGACY_ORIGINS)) {
    origins.add(origin);
  }

  for (const origin of readProviderDeploymentOrigins(env)) {
    origins.add(origin);
  }

  return origins;
}

/** Origin + Sec-Fetch-Site attestation under the shared Wiki write policy. */
export function evaluateBrowserWriteAttestation(
  request: Request,
  options: BrowserWriteAttestationOptions = {},
): BrowserWriteAttestationResult {
  return evaluateBrowserWriteOrigin(request, () => getBrowserWriteAllowedOrigins(request, options));
}

export type { BrowserWriteAttestationResult };

function firstHeaderValue(value: string | null): string | null {
  return value?.split(',')[0]?.trim() || null;
}
