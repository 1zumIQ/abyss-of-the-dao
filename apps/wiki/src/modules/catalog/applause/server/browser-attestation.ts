import 'server-only';

import { normalizeOrigin, parseOriginList } from '@/platform/http';
import { getRequestOrigin } from '@/platform/http/server';

/**
 * Soft browser attestation for applause POST.
 *
 * Goals:
 * - Block naive headless/curl traffic that omits browser headers
 * - Block cross-origin browser fetches (Origin / Sec-Fetch-Site are browser-controlled)
 * - Keep official same-origin pages and /embed iframes (allow-same-origin) working
 *
 * Not a cryptographic proof: non-browser clients can forge these headers.
 * Rate limits remain the cost boundary.
 */
export type ApplauseWriteAttestationResult =
  | { ok: true }
  | { ok: false; reason: 'missing-origin' | 'invalid-origin' | 'origin-not-allowed' | 'sec-fetch-site' };

function readHeader(headers: Headers, name: string): string | null {
  const value = headers.get(name);
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

/** Parse a browser Origin header; requires an exact origin form (no path/query). */
export function parseApplauseOriginHeader(value: string | null): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed === 'null') return null;
  try {
    const url = new URL(trimmed);
    if (url.username || url.password) return null;
    // Browsers send bare origins; reject path/query/hash noise.
    if (url.origin !== trimmed) return null;
    return url.origin;
  } catch {
    return null;
  }
}

/**
 * Origins allowed for applause writes for this request.
 * Always includes the deployment origin of the request itself, plus optional
 * `APPLAUSE_ALLOWED_ORIGINS` and common Vercel/site env origins for dual-host setups.
 */
export function getApplauseWriteAllowedOrigins(
  request: Request,
  env: Record<string, string | undefined> = process.env,
): ReadonlySet<string> {
  const origins = new Set<string>();

  const selfOrigin = normalizeOrigin(getRequestOrigin(request));
  if (selfOrigin) origins.add(selfOrigin);

  for (const origin of parseOriginList(env.APPLAUSE_ALLOWED_ORIGINS)) {
    origins.add(origin);
  }

  for (const key of [
    'NEXT_PUBLIC_SITE_URL',
    'NEXT_PUBLIC_CANONICAL_ORIGIN',
  ] as const) {
    const origin = normalizeOrigin(env[key]);
    if (origin) origins.add(origin);
  }

  // Dual-host migration list already maintained for preference import.
  for (const origin of parseOriginList(env.NEXT_PUBLIC_LEGACY_ORIGINS)) {
    origins.add(origin);
  }

  if (env.DAOYUAN_ENVIRONMENT === undefined) {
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
      if (origin) origins.add(origin);
    }
  }

  return origins;
}

/**
 * Evaluate Origin + Sec-Fetch-Site for an applause write request.
 *
 * Policy:
 * - Origin is required and must match the allowlist (opaque `null` rejected)
 * - Sec-Fetch-Site may be absent (non-browser tools with a valid Origin for ops)
 * - When present, Sec-Fetch-Site must be exactly `same-origin`
 * - Referer is intentionally ignored (embed uses referrerpolicy=no-referrer)
 */
export function evaluateApplauseWriteBrowserAttestation(
  request: Request,
  env: Record<string, string | undefined> = process.env,
): ApplauseWriteAttestationResult {
  const originHeader = readHeader(request.headers, 'origin');
  if (originHeader == null) return { ok: false, reason: 'missing-origin' };

  const origin = parseApplauseOriginHeader(originHeader);
  if (!origin) return { ok: false, reason: 'invalid-origin' };

  const allowed = getApplauseWriteAllowedOrigins(request, env);
  if (!allowed.has(origin)) return { ok: false, reason: 'origin-not-allowed' };

  const secFetchSite = readHeader(request.headers, 'sec-fetch-site');
  if (secFetchSite != null && secFetchSite !== 'same-origin') {
    return { ok: false, reason: 'sec-fetch-site' };
  }

  return { ok: true };
}
