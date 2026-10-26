import 'server-only';

import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { EmbedCookieProbeRequest, EmbedCookieProbeResponse } from '@daoyuan/auth/contracts';

/** Issues an identity-free challenge or verifies its partitioned Cookie round trip. */
export function probeEmbedCookie(
  request: EmbedCookieProbeRequest,
  cookie: string | undefined,
): EmbedCookieProbeResponse {
  if (request.operation === 'issue') {
    return { operation: 'issued', challenge: randomBytes(32).toString('base64url') };
  }

  const actual = Buffer.from(cookie ?? '');
  const expected = Buffer.from(request.challenge);
  const matches = actual.length === expected.length && timingSafeEqual(actual, expected);
  return { operation: 'confirmed', cookieRoundTrip: matches ? 'available' : 'unavailable' };
}
