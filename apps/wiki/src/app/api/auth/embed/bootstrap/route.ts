import { NextResponse } from 'next/server';
import {
  authError,
  decryptDiscordSessionToken,
  defineAuthRoute,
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

export const POST = defineAuthRoute({
  operation: 'bootstrap_embed_session',
  attestation: 'browser-write',
  async handler(request, { stage }) {
    const config = readAuthSessionRuntimeConfig();
    stage('parse_request');
    const grant = await parseEmbedBootstrapRequest(request);
    if (!grant) return authError('INVALID_REQUEST', 400);
    stage('redeem_grant');
    const token = await redeemEmbedGrant(
      grant,
      createRuntimeEmbedGrantRepository(config.environment),
    );
    if (!token) return authError('UNAUTHORIZED', 401);
    stage('verify_session');
    await decryptDiscordSessionToken(token, config);
    stage('set_cookie');
    const response = new NextResponse(null, { status: 204 });
    setAuthCookie(response, config, 'embed', token);
    return response;
  },
});
