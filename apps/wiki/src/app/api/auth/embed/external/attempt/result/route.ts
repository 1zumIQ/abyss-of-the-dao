import { NextResponse } from 'next/server';
import {
  encodeExternalAuthAttemptResultResponse,
  externalAuthAttemptResultResponseCodec,
  type ExternalAuthAttemptResultResponse,
} from '@daoyuan/auth/contracts';
import {
  parseExternalAuthAttemptResultRequest,
  pollExternalEmbedAuthAttempt,
} from '@daoyuan/auth/wiki/external-embed';
import {
  authError,
  decryptDiscordSessionToken,
  defineAuthRoute,
  readAuthSessionRuntimeConfig,
  setAuthCookie,
} from '@/platform/auth/server';
import {
  createRuntimeExternalEmbedAttemptRepository,
} from '@/platform/auth/repositories';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function resultJson(result: ExternalAuthAttemptResultResponse): Response {
  const body = encodeExternalAuthAttemptResultResponse(result);
  return Response.json(externalAuthAttemptResultResponseCodec.currentSchema.parse(body));
}

export const POST = defineAuthRoute({
  operation: 'poll_external_embed_attempt',
  attestation: 'browser-write',
  async handler(request, { stage }) {
    const config = readAuthSessionRuntimeConfig();
    stage('parse_request');
    const parsed = await parseExternalAuthAttemptResultRequest(request);
    if (!parsed) return authError('INVALID_REQUEST', 400);
    stage('poll_attempt');
    const polled = await pollExternalEmbedAuthAttempt(
      parsed.attemptId,
      parsed.pollSecret,
      createRuntimeExternalEmbedAttemptRepository(config.environment),
    );
    stage('response');
    if (polled.kind === 'invalid') return authError('UNAUTHORIZED', 401);
    if (polled.kind === 'pending') return resultJson({ status: 'pending' });
    if (!polled.result.ok) return resultJson({ status: polled.result.error });

    stage('verify_session');
    await decryptDiscordSessionToken(polled.result.sessionToken, config);
    stage('response');
    const response = new NextResponse(
      JSON.stringify(encodeExternalAuthAttemptResultResponse({ status: 'succeeded' })),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
    setAuthCookie(response, config, 'embed', polled.result.sessionToken);
    return response;
  },
});
