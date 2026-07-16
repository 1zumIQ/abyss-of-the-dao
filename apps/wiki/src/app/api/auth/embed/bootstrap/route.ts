import { NextResponse } from 'next/server';
import { evaluateApplauseWriteBrowserAttestation } from '@/modules/catalog/applause/server';
import {
  AUTH_NO_STORE_HEADERS,
  authJson,
  authServiceUnavailable,
  decryptDiscordSessionToken,
  readAuthSessionRuntimeConfig,
  setEmbedSessionCookie,
} from '@/modules/auth/server';
import {
  createRuntimeEmbedGrantRepository,
  parseEmbedBootstrapRequest,
  redeemEmbedGrant,
} from '@/modules/auth/embed-session/server';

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
    const token = await redeemEmbedGrant(
      parsed.grant,
      createRuntimeEmbedGrantRepository(config.environment),
    );
    if (!token) return authJson({ error: 'UNAUTHORIZED' }, 401);
    await decryptDiscordSessionToken(token, config);
    const response = new NextResponse(null, { status: 204, headers: AUTH_NO_STORE_HEADERS });
    setEmbedSessionCookie(response, token, config);
    return response;
  } catch {
    return authServiceUnavailable();
  }
}
