import { parseBrowserOriginHeader } from '@daoyuan/http/origins';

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

/**
 * Evaluate Origin + Sec-Fetch-Site for a state-changing browser request
 * against the origins the delivery trusts. Referer is intentionally ignored
 * because embedded surfaces use no-referrer.
 */
export function evaluateBrowserWriteOrigin(
  request: Request,
  allowedOrigins: () => ReadonlySet<string>,
): BrowserWriteAttestationResult {
  const originHeader = readHeader(request.headers, 'origin');
  if (originHeader == null) return { ok: false, reason: 'missing-origin' };

  const origin = parseBrowserOriginHeader(originHeader);
  if (!origin) return { ok: false, reason: 'invalid-origin' };

  if (!allowedOrigins().has(origin)) return { ok: false, reason: 'origin-not-allowed' };

  // Older browsers send none; a present header must say same-origin, so a blank one is refused.
  const secFetchSite = request.headers.get('sec-fetch-site');
  if (secFetchSite !== null && secFetchSite.trim() !== 'same-origin') {
    return { ok: false, reason: 'sec-fetch-site' };
  }

  return { ok: true };
}

function readHeader(headers: Headers, name: string): string | null {
  const value = headers.get(name);
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}
