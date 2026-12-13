import { NextResponse } from 'next/server';
import {
  encodeExternalAuthAttemptResultResponse,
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
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function resultJson(result: ExternalAuthAttemptResultResponse): Response {
  const body = encodeExternalAuthAttemptResultResponse(result);
  return Response.json(body);
}

export const POST = defineAuthRoute({
  operation: 'poll_external_embed_attempt',
  attestation: 'browser-write',
  handler(request, { stage }) {
    return runPromise(Effect.gen(function* () {
      const config = readAuthSessionRuntimeConfig();
      stage('parse_request');
      const parsed = yield* portStep(() => parseExternalAuthAttemptResultRequest(request));
      if (!parsed) return authError('INVALID_REQUEST', 400);
      stage('poll_attempt');
      const polled = yield* portStep(() => pollExternalEmbedAuthAttempt(
        parsed.attemptId,
        parsed.pollSecret,
        createRuntimeExternalEmbedAttemptRepository(config.environment),
      ));
      stage('response');
      if (polled.kind === 'invalid') return authError('UNAUTHORIZED', 401);
      if (polled.kind === 'pending') return resultJson({ status: 'pending' });
      if (!polled.result.ok) return resultJson({ status: polled.result.error });

      const { sessionToken } = polled.result;
      stage('verify_session');
      yield* portStep(() => decryptDiscordSessionToken(sessionToken, config));
      stage('response');
      const response = new NextResponse(
        JSON.stringify(encodeExternalAuthAttemptResultResponse({ status: 'succeeded' })),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
      setAuthCookie(response, config, 'embed', sessionToken);
      return response;
    }));
  },
});
