import {
  encodeDpopAttemptResultResponse,
  type DpopAttemptResultResponse,
} from '@daoyuan/auth/contracts';
import {
  parseDpopAttemptResultRequest,
  pollDpopConsumerAttempt,
} from '@daoyuan/auth/wiki/dpop-consumer';
import {
  authError,
  defineAuthRoute,
  readAuthSessionRuntimeConfig,
} from '@/platform/auth/server';
import {
  createRuntimeDpopAttemptRepository,
} from '@/platform/auth/repositories';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function resultJson(result: DpopAttemptResultResponse): Response {
  const body = encodeDpopAttemptResultResponse(result);
  return Response.json(body);
}

export const POST = defineAuthRoute({
  operation: 'poll_dpop_attempt',
  attestation: 'browser-write',
  handler(request, { stage }) {
    return runPromise(Effect.gen(function* () {
      const config = readAuthSessionRuntimeConfig();
      stage('parse_request');
      const parsed = yield* portStep(() => parseDpopAttemptResultRequest(request));
      if (!parsed) return authError('INVALID_REQUEST', 400);
      stage('poll_attempt');
      const polled = yield* portStep(() => pollDpopConsumerAttempt(
        parsed.attempt,
        parsed.pollSecret,
        createRuntimeDpopAttemptRepository(config.environment),
      ));
      stage('response');
      if (polled.kind === 'invalid') return authError('UNAUTHORIZED', 401);
      if (polled.kind === 'pending') return resultJson({ status: 'pending' });
      if (!polled.result.ok) return resultJson({ status: polled.result.error });

      return resultJson({
        status: 'succeeded',
        attempt: parsed.attempt,
        grant: polled.result.grant,
      });
    }));
  },
});
