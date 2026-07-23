import {
  dpopAttemptResultResponseCodec,
  encodeDpopAttemptResultResponse,
  type DpopAttemptResultResponse,
} from '@daoyuan/auth/contracts';
import {
  createRuntimeDpopAttemptRepository,
  mintDpopConsumerAccessToken,
  parseDpopAttemptResultRequest,
  pollDpopConsumerAttempt,
} from '@/modules/auth/dpop-consumer/server';
import { evaluateApplauseWriteBrowserAttestation } from '@/modules/catalog/applause/server';
import {
  AUTH_NO_STORE_HEADERS,
  authError,
  authServiceUnavailable,
  readAuthSessionRuntimeConfig,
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
  if (!evaluateApplauseWriteBrowserAttestation(request).ok) {
    return authError('FORBIDDEN', 403);
  }
  try {
    const config = readAuthSessionRuntimeConfig();
    const parsed = await parseDpopAttemptResultRequest(request);
    if (!parsed) return authError('INVALID_REQUEST', 400);
    const polled = await pollDpopConsumerAttempt(
      parsed.attempt,
      parsed.pollSecret,
      createRuntimeDpopAttemptRepository(config.environment),
    );
    if (polled.kind === 'invalid') return authError('UNAUTHORIZED', 401);
    if (polled.kind === 'pending') return resultJson({ status: 'pending' });
    if (!polled.result.ok) return resultJson({ status: polled.result.error });

    const minted = await mintDpopConsumerAccessToken(
      parsed.attempt,
      polled.result.subject,
      config,
    );
    return resultJson({
      status: 'succeeded',
      attempt: parsed.attempt,
      ...minted,
    });
  } catch {
    return authServiceUnavailable();
  }
}
