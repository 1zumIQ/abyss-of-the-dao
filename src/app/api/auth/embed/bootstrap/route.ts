import { NextResponse } from 'next/server';
import { evaluateApplauseWriteBrowserAttestation } from '../../../../../server/applause/browser-attestation';
import { setEmbedSessionCookie } from '../../../../../server/auth/cookies';
import { readAuthSessionRuntimeConfig } from '../../../../../server/auth/config';
import { redeemEmbedGrant } from '../../../../../server/auth/embed-grant';
import { parseEmbedBootstrapRequest } from '../../../../../server/auth/embed-request';
import { AUTH_NO_STORE_HEADERS, authJson, authServiceUnavailable } from '../../../../../server/auth/response';
import { decryptDiscordSessionToken } from '../../../../../server/auth/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (!evaluateApplauseWriteBrowserAttestation(request).ok) {
    return authJson({ error: 'FORBIDDEN' }, 403);
  }
  try {
    const config = readAuthSessionRuntimeConfig();
    const parsed = await parseEmbedBootstrapRequest(request);
    if (!parsed.ok) {
      return authJson({ error: 'INVALID_REQUEST' }, 400);
    }
    const token = await redeemEmbedGrant(parsed.grant, config);
    if (!token) return authJson({ error: 'UNAUTHORIZED' }, 401);
    await decryptDiscordSessionToken(token, config);
    const response = new NextResponse(null, { status: 204, headers: AUTH_NO_STORE_HEADERS });
    setEmbedSessionCookie(response, token, config);
    return response;
  } catch {
    return authServiceUnavailable();
  }
}
