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
import { evaluateBrowserWriteAttestation } from '@/platform/http/server';
import {
  AUTH_NO_STORE_HEADERS,
  authError,
  authServiceUnavailable,
  readAuthSessionRuntimeConfig,
  logAuthRequestFailure,
} from '@/modules/auth/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function resultJson(result: DpopAttemptResultResponse): Response {
  const body = encodeDpopAttemptResultResponse(result);
  return Response.json(dpopAttemptResultResponseCodec.currentSchema.parse(body), {
    headers: AUTH_NO_STORE_HEADERS,
  });
}

export async function POST(request: Request) {
  if (!evaluateBrowserWriteAttestation(request).ok) {
    return authError('FORBIDDEN', 403);
  }
  let stage = 'config';
  try {
    const config = readAuthSessionRuntimeConfig();
    stage = 'parse_request';
    const parsed = await parseDpopAttemptResultRequest(request);
    if (!parsed) return authError('INVALID_REQUEST', 400);
    stage = 'poll_attempt';
    const polled = await pollDpopConsumerAttempt(
      parsed.attempt,
      parsed.pollSecret,
      createRuntimeDpopAttemptRepository(config.environment),
    );
    stage = 'response';
    if (polled.kind === 'invalid') return authError('UNAUTHORIZED', 401);
    if (polled.kind === 'pending') return resultJson({ status: 'pending' });
    if (!polled.result.ok) return resultJson({ status: polled.result.error });

    return resultJson({
      status: 'succeeded',
      attempt: parsed.attempt,
      grant: polled.result.grant,
    });
  } catch (error) {
    return authServiceUnavailable(logAuthRequestFailure('poll_dpop_attempt', stage, error));
  }
}
