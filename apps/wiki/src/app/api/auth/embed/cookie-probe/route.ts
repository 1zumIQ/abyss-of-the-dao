import { randomBytes, timingSafeEqual } from 'node:crypto';
import {
  decodeEmbedCookieProbeRequest,
  encodeEmbedCookieProbeResponse,
} from '@daoyuan/auth/contracts';
import { NextRequest, NextResponse } from 'next/server';

import { evaluateBrowserWriteAttestation } from '@/platform/http/server';
import {
  AUTH_NO_STORE_HEADERS,
  authError,
  authServiceUnavailable,
  clearAuthCookies,
  authCookieName,
  readAuthSessionRuntimeConfig,
  setAuthCookie,
  logAuthRequestFailure,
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
  if (!evaluateBrowserWriteAttestation(request).ok) {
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

  let stage = 'config';
  try {
    const config = readAuthSessionRuntimeConfig();
    stage = parsed.operation === 'issue' ? 'issue_probe' : 'confirm_probe';
    if (parsed.operation === 'issue') {
      const challenge = randomBytes(32).toString('base64url');
      const response = NextResponse.json(encodeEmbedCookieProbeResponse({
        operation: 'issued',
        challenge,
      }), { headers: AUTH_NO_STORE_HEADERS });
      setAuthCookie(response, config, 'embed-probe', challenge);
      return response;
    }

    const cookieRoundTrip = matchesChallenge(
      request.cookies.get(authCookieName(config, 'embed-probe'))?.value,
      parsed.challenge,
    )
      ? 'available'
      : 'unavailable';
    const response = NextResponse.json(encodeEmbedCookieProbeResponse({
      operation: 'confirmed',
      cookieRoundTrip,
    }), { headers: AUTH_NO_STORE_HEADERS });
    clearAuthCookies(response, config, 'embed-probe');
    return response;
  } catch (error) {
    return authServiceUnavailable(logAuthRequestFailure('probe_embed_cookie', stage, error));
  }
}
