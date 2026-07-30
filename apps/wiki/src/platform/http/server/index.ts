import 'server-only';

import {
  resolveProviderRequestOrigin,
} from '#wiki/provider/request-identity';

export function getRequestUrl(request: Request): URL {
  return new URL(request.url);
}

export type HttpHeaderReader = {
  get(name: string): string | null;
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

function firstHeaderValue(value: string | null): string | null {
  return value?.split(',')[0]?.trim() || null;
}
