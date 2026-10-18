import { randomBytes, timingSafeEqual } from 'node:crypto';
import {
  decodeEmbedCookieProbeRequest,
  encodeEmbedCookieProbeResponse,
} from '@daoyuan/auth/contracts';
import { NextRequest, NextResponse } from 'next/server';

import { evaluateApplauseWriteBrowserAttestation } from '@/modules/catalog/applause/server';
import {
  AUTH_NO_STORE_HEADERS,
  authError,
  authServiceUnavailable,
  clearEmbedCookieProbe,
  embedCookieProbeName,
  readAuthSessionRuntimeConfig,
  setEmbedCookieProbe,
} from '@/modules/auth/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function matchesChallenge(actual: string | undefined, expected: string): boolean {
  if (!actual) return false;
  const actualBytes = Buffer.from(actual);
  const expectedBytes = Buffer.from(expected);
  return actualBytes.length === expectedBytes.length
    && timingSafeEqual(actualBytes, expectedBytes);
}

export async function POST(request: NextRequest) {
  if (!evaluateApplauseWriteBrowserAttestation(request).ok) {
    return authError('FORBIDDEN', 403);
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return authError('INVALID_REQUEST', 400);
  }
  const parsed = decodeEmbedCookieProbeRequest(payload);
  if (!parsed) return authError('INVALID_REQUEST', 400);

  try {
    const config = readAuthSessionRuntimeConfig();
    if (parsed.operation === 'issue') {
      const challenge = randomBytes(32).toString('base64url');
      const response = NextResponse.json(encodeEmbedCookieProbeResponse({
        operation: 'issued',
        challenge,
      }), { headers: AUTH_NO_STORE_HEADERS });
      setEmbedCookieProbe(response, challenge, config);
      return response;
    }

    const cookieRoundTrip = matchesChallenge(
      request.cookies.get(embedCookieProbeName(config))?.value,
      parsed.challenge,
    )
      ? 'available'
      : 'unavailable';
    const response = NextResponse.json(encodeEmbedCookieProbeResponse({
      operation: 'confirmed',
      cookieRoundTrip,
    }), { headers: AUTH_NO_STORE_HEADERS });
    clearEmbedCookieProbe(response, config);
    return response;
  } catch {
    return authServiceUnavailable();
  }
}

