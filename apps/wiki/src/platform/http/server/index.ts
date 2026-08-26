import 'server-only';

import { normalizeOrigin, parseOriginList } from '@/platform/http';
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

/**
 * Soft browser attestation for state-changing requests.
 *
 * This blocks requests that omit normal browser headers and cross-origin
 * browser fetches while keeping same-origin pages and sandboxed embeds with
 * `allow-same-origin` working. It is not cryptographic proof: endpoint auth,
 * one-time capabilities, and rate limits remain the security boundaries.
 */
export type BrowserWriteAttestationResult =
  | { ok: true }
  | {
      ok: false;
      reason: 'missing-origin' | 'invalid-origin' | 'origin-not-allowed' | 'sec-fetch-site';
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

export function getQueryParam(request: Request, name: string): string | undefined {
  return getRequestUrl(request).searchParams.get(name) || undefined;
}

export function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/gu, '&amp;')
    .replace(/"/gu, '&quot;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;');
}

/** Parse a browser Origin header; requires an exact origin form (no path/query). */
export function parseBrowserOriginHeader(value: string | null): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed === 'null') return null;
  try {
    const url = new URL(trimmed);
    if (url.username || url.password) return null;
    if (url.origin !== trimmed) return null;
    return url.origin;
  } catch {
    return null;
  }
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

/**
 * Evaluate Origin + Sec-Fetch-Site for a state-changing browser request.
 * Referer is intentionally ignored because embedded surfaces use no-referrer.
 */
export function evaluateBrowserWriteAttestation(
  request: Request,
  options: BrowserWriteAttestationOptions = {},
): BrowserWriteAttestationResult {
  const originHeader = readHeader(request.headers, 'origin');
  if (originHeader == null) return { ok: false, reason: 'missing-origin' };

  const origin = parseBrowserOriginHeader(originHeader);
  if (!origin) return { ok: false, reason: 'invalid-origin' };

  const allowed = getBrowserWriteAllowedOrigins(request, options);
  if (!allowed.has(origin)) return { ok: false, reason: 'origin-not-allowed' };

  const secFetchSite = readHeader(request.headers, 'sec-fetch-site');
  if (secFetchSite != null && secFetchSite !== 'same-origin') {
    return { ok: false, reason: 'sec-fetch-site' };
  }

  return { ok: true };
}

function firstHeaderValue(value: string | null): string | null {
  return value?.split(',')[0]?.trim() || null;
}

function readHeader(headers: Headers, name: string): string | null {
  const value = headers.get(name);
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}
