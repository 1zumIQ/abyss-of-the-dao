import {
  dpopAttemptResultResponseCodec,
  encodeDpopAttemptResultResponse,
  type DpopAttemptResultResponse,
} from '@daoyuan/auth/contracts';
import {
  createRuntimeDpopAttemptRepository,
  parseDpopAttemptResultRequest,
  pollDpopConsumerAttempt,
} from '@/modules/auth/dpop-consumer/server';
import {
  authError,
  defineAuthRoute,
  readAuthSessionRuntimeConfig,
} from '@/modules/auth/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function resultJson(result: DpopAttemptResultResponse): Response {
  const body = encodeDpopAttemptResultResponse(result);
  return Response.json(dpopAttemptResultResponseCodec.currentSchema.parse(body));
}

export const POST = defineAuthRoute({
  operation: 'poll_dpop_attempt',
  attestation: 'browser-write',
  async handler(request, { stage }) {
    const config = readAuthSessionRuntimeConfig();
    stage('parse_request');
    const parsed = await parseDpopAttemptResultRequest(request);
    if (!parsed) return authError('INVALID_REQUEST', 400);
    stage('poll_attempt');
    const polled = await pollDpopConsumerAttempt(
      parsed.attempt,
      parsed.pollSecret,
      createRuntimeDpopAttemptRepository(config.environment),
    );
    stage('response');
    if (polled.kind === 'invalid') return authError('UNAUTHORIZED', 401);
    if (polled.kind === 'pending') return resultJson({ status: 'pending' });
    if (!polled.result.ok) return resultJson({ status: polled.result.error });

    return resultJson({
      status: 'succeeded',
      attempt: parsed.attempt,
      grant: polled.result.grant,
    });
  },
});
