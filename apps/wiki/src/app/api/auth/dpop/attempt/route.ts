import {
  encodeDpopAttemptCreateResponse,
} from '@daoyuan/auth/contracts';
import {
  createDpopConsumerAttempt,
  parseDpopAttemptCreateRequest,
} from '@daoyuan/auth/wiki/dpop-consumer';
import {
  authError,
  defineAuthRoute,
  readDiscordOAuthRuntimeConfig,
} from '@/platform/auth/server';
import {
  createRuntimeDpopAttemptRepository,
} from '@/platform/auth/repositories';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = defineAuthRoute({
  operation: 'create_dpop_attempt',
  attestation: 'browser-write',
  handler(request, { stage }) {
    return runPromise(Effect.gen(function* () {
      const config = readDiscordOAuthRuntimeConfig();
      stage('parse_request');
      const parsed = yield* portStep(() => parseDpopAttemptCreateRequest(request));
      if (!parsed) return authError('INVALID_REQUEST', 400);
      stage('create_attempt');
      const attempt = yield* portStep(() => createDpopConsumerAttempt(
        parsed,
        config.authOrigin,
        createRuntimeDpopAttemptRepository(config.environment),
      ));
      stage('response');
      const body = encodeDpopAttemptCreateResponse(attempt);
      return Response.json(body, { status: 201 });
    }));
  },
});
