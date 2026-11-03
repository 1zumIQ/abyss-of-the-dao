import 'server-only';

import { createHash, timingSafeEqual } from 'node:crypto';

const DEFAULT_BEARER_MAX_LENGTH = 256;

function digestSecret(secret: string): Buffer {
  return createHash('sha256').update(secret, 'utf8').digest();
}

/**
 * Compares a presented secret with the configured one in constant time.
 * Both sides are digested first, so neither length nor content leaks.
 */
export function secretsEqual(candidate: string, expected: string): boolean {
  return timingSafeEqual(digestSecret(candidate), digestSecret(expected));
}

/**
 * The exact `Bearer <token>` credential of a request, or null when the
 * header is absent, uses another scheme, is empty or exceeds `maxLength`.
 */
export function readBearerCredential(
  request: Request,
  maxLength = DEFAULT_BEARER_MAX_LENGTH,
): string | null {
  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) return null;
  const candidate = authorization.slice('Bearer '.length);
  if (candidate.length === 0 || candidate.length > maxLength) return null;
  return candidate;
}

/** Whether the request carries exactly `expected` as its Bearer credential. */
export function hasBearerSecret(
  request: Request,
  expected: string,
  maxLength = DEFAULT_BEARER_MAX_LENGTH,
): boolean {
  const candidate = readBearerCredential(request, maxLength);
  return candidate !== null && secretsEqual(candidate, expected);
}
