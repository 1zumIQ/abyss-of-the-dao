import 'server-only';

import { resolveRuntimeEnvironment } from '@daoyuan/schema/runtime-environment';

export const WORKSHOP_PUBLIC_SITE_ORIGIN_VARIABLE = 'PUBLIC_SITE_ORIGIN' as const;

export type WorkshopBrowserMutationGuardResult =
  | Readonly<{ ok: true }>
  | Readonly<{
    ok: false;
    reason: 'CONFIGURATION_INVALID' | 'ORIGIN_FORBIDDEN' | 'FETCH_SITE_FORBIDDEN';
  }>;

function isLoopback(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

const WORKSHOP_DEVELOPMENT_DIRECT_ORIGINS = new Set([
  'http://127.0.0.1:3001',
  'http://localhost:3001',
]);

function isAllowedWorkshopDirectOrigin(
  request: Request,
  environment: Readonly<Record<string, string | undefined>>,
  requestOrigin: string,
): boolean {
  const runtime = resolveRuntimeEnvironment(environment);
  if (runtime.invalidVariables.length > 0 || runtime.environment === null) return false;
  if (request.headers.get('origin') !== requestOrigin) return false;

  if (runtime.environment === 'development') {
    return WORKSHOP_DEVELOPMENT_DIRECT_ORIGINS.has(requestOrigin);
  }
  if (runtime.environment !== 'preview') return false;

  const url = new URL(request.url);
  return url.protocol === 'https:'
    && url.username === ''
    && url.password === '';
}

export function resolveWorkshopPublicSiteOrigin(
  environment: Readonly<Record<string, string | undefined>>,
): string | null {
  const rawOrigin = environment[WORKSHOP_PUBLIC_SITE_ORIGIN_VARIABLE];
  if (!rawOrigin || rawOrigin !== rawOrigin.trim()) return null;

  try {
    const parsed = new URL(rawOrigin);
    if (
      parsed.origin !== rawOrigin
      || parsed.username !== ''
      || parsed.password !== ''
      || (
        parsed.protocol !== 'https:'
        && !(parsed.protocol === 'http:' && isLoopback(parsed.hostname))
      )
    ) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Fail-closed CSRF boundary for browser mutations authenticated by the primary
 * Workshop session cookie. This check must run before body parsing or identity
 * and persistence composition. External callbacks and internal maintenance
 * routes use their own authentication and intentionally do not call it.
 */
export function evaluateWorkshopBrowserMutation(
  request: Request,
  environment: Readonly<Record<string, string | undefined>>,
): WorkshopBrowserMutationGuardResult {
  const expectedOrigin = resolveWorkshopPublicSiteOrigin(environment);
  if (!expectedOrigin) {
    return { ok: false, reason: 'CONFIGURATION_INVALID' };
  }

  const requestOrigin = new URL(request.url).origin;
  if (
    request.headers.get('origin') !== expectedOrigin
    && !isAllowedWorkshopDirectOrigin(request, environment, requestOrigin)
  ) {
    return { ok: false, reason: 'ORIGIN_FORBIDDEN' };
  }

  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite !== null && fetchSite !== 'same-origin') {
    return { ok: false, reason: 'FETCH_SITE_FORBIDDEN' };
  }

  return { ok: true };
}
