import { NextResponse } from 'next/server';
import { evaluateBrowserWriteAttestation } from '@/platform/http/server';
import {
  AUTH_NO_STORE_HEADERS,
  authError,
  authServiceUnavailable,
  decryptDiscordSessionToken,
  readAuthSessionRuntimeConfig,
  setEmbedSessionCookie,
  logAuthRequestFailure,
} from '@/modules/auth/server';
import {
  createRuntimeEmbedGrantRepository,
  parseEmbedBootstrapRequest,
  redeemEmbedGrant,
} from '@/modules/auth/embed-session/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (!evaluateBrowserWriteAttestation(request).ok) {
    return authError('FORBIDDEN', 403);
  }
  let stage = 'config';
  try {
    const config = readAuthSessionRuntimeConfig();
    stage = 'parse_request';
    const parsed = await parseEmbedBootstrapRequest(request);
    if (!parsed.ok) {
      return authError('INVALID_REQUEST', 400);
    }
    stage = 'redeem_grant';
    const token = await redeemEmbedGrant(
      parsed.grant,
      createRuntimeEmbedGrantRepository(config.environment),
    );
    if (!token) return authError('UNAUTHORIZED', 401);
    stage = 'verify_session';
    await decryptDiscordSessionToken(token, config);
    stage = 'set_cookie';
    const response = new NextResponse(null, { status: 204, headers: AUTH_NO_STORE_HEADERS });
    setEmbedSessionCookie(response, token, config);
    return response;
  } catch (error) {
    return authServiceUnavailable(logAuthRequestFailure('bootstrap_embed_session', stage, error));
  }
}
