import { randomBytes, timingSafeEqual } from 'node:crypto';
import {
  decodeEmbedCookieProbeRequest,
  encodeEmbedCookieProbeResponse,
} from '@daoyuan/auth/contracts';
import { NextRequest, NextResponse } from 'next/server';

import {
  authError,
  authCookieName,
  clearAuthCookies,
  defineAuthRoute,
  readAuthSessionRuntimeConfig,
  setAuthCookie,
} from '@/platform/auth/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function matchesChallenge(actual: string | undefined, expected: string): boolean {
  if (!actual) return false;
  const actualBytes = Buffer.from(actual);
  const expectedBytes = Buffer.from(expected);
  return actualBytes.length === expectedBytes.length
    && timingSafeEqual(actualBytes, expectedBytes);
}

async function readProbeRequest(request: NextRequest) {
  try {
    return decodeEmbedCookieProbeRequest(await request.json());
  } catch {
    return null;
  }
}

export const POST = defineAuthRoute<NextRequest>({
  operation: 'probe_embed_cookie',
  attestation: 'browser-write',
  async handler(request, { stage }) {
    const parsed = await readProbeRequest(request);
    if (!parsed) return authError('INVALID_REQUEST', 400);

    const config = readAuthSessionRuntimeConfig();
    stage(parsed.operation === 'issue' ? 'issue_probe' : 'confirm_probe');
    if (parsed.operation === 'issue') {
      const challenge = randomBytes(32).toString('base64url');
      const response = NextResponse.json(encodeEmbedCookieProbeResponse({
        operation: 'issued',
        challenge,
      }));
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
    }));
    clearAuthCookies(response, config, 'embed-probe');
    return response;
  },
});
