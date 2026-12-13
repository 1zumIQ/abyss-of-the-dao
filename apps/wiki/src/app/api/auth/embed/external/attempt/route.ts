import {
  encodeExternalAuthAttemptCreateResponse,
} from '@daoyuan/auth/contracts';
import {
  createExternalEmbedAuthAttempt,
  parseExternalAuthAttemptCreateRequest,
} from '@daoyuan/auth/wiki/external-embed';
import {
  authError,
  defineAuthRoute,
  readDiscordOAuthRuntimeConfig,
} from '@/platform/auth/server';
import {
  createRuntimeExternalEmbedAttemptRepository,
} from '@/platform/auth/repositories';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = defineAuthRoute({
  operation: 'create_external_embed_attempt',
  attestation: 'browser-write',
  handler(request, { stage }) {
    return runPromise(Effect.gen(function* () {
      const config = readDiscordOAuthRuntimeConfig();
      stage('parse_request');
      const parsed = yield* portStep(() => parseExternalAuthAttemptCreateRequest(request));
      if (!parsed) return authError('INVALID_REQUEST', 400);
      stage('create_attempt');
      const attempt = yield* portStep(() => createExternalEmbedAuthAttempt(
        parsed.returnTo,
        parsed.legalVersion,
        config.authOrigin,
        createRuntimeExternalEmbedAttemptRepository(config.environment),
      ));
      stage('response');
      const body = encodeExternalAuthAttemptCreateResponse(attempt);
      return Response.json(body, { status: 201 });
    }));
  },
});
