import { NextResponse } from 'next/server';
import { evaluateBrowserWriteAttestation } from '@/platform/http/server';
import {
  AUTH_NO_STORE_HEADERS,
  authError,
  authServiceUnavailable,
  decryptDiscordSessionToken,
  readAuthSessionRuntimeConfig,
  setAuthCookie,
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
  try {
    const config = readAuthSessionRuntimeConfig();
    const grant = await parseEmbedBootstrapRequest(request);
    if (!grant) return authError('INVALID_REQUEST', 400);
    const token = await redeemEmbedGrant(
      grant,
      createRuntimeEmbedGrantRepository(config.environment),
    );
    if (!token) return authError('UNAUTHORIZED', 401);
    await decryptDiscordSessionToken(token, config);
    const response = new NextResponse(null, { status: 204, headers: AUTH_NO_STORE_HEADERS });
    setAuthCookie(response, config, 'embed', token);
    return response;
  } catch {
    return authServiceUnavailable();
  }
}
