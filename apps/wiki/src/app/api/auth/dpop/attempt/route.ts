import {
  dpopAttemptCreateResponseCodec,
  encodeDpopAttemptCreateResponse,
} from '@daoyuan/auth/contracts';
import {
  createDpopConsumerAttempt,
  createRuntimeDpopAttemptRepository,
  parseDpopAttemptCreateRequest,
} from '@/modules/auth/dpop-consumer/server';
import { evaluateBrowserWriteAttestation } from '@/platform/http/server';
import {
  AUTH_NO_STORE_HEADERS,
  authError,
  authServiceUnavailable,
  readDiscordOAuthRuntimeConfig,
  logAuthRequestFailure,
} from '@/modules/auth/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (!evaluateBrowserWriteAttestation(request).ok) {
    return authError('FORBIDDEN', 403);
  }
  let stage = 'config';
  try {
    const config = readDiscordOAuthRuntimeConfig();
    stage = 'parse_request';
    const parsed = await parseDpopAttemptCreateRequest(request);
    if (!parsed) return authError('INVALID_REQUEST', 400);
    stage = 'create_attempt';
    const attempt = await createDpopConsumerAttempt(
      parsed,
      config.authOrigin,
      createRuntimeDpopAttemptRepository(config.environment),
    );
    stage = 'response';
    const body = encodeDpopAttemptCreateResponse(attempt);
    return Response.json(dpopAttemptCreateResponseCodec.currentSchema.parse(body), {
      status: 201,
      headers: AUTH_NO_STORE_HEADERS,
    });
  } catch (error) {
    return authServiceUnavailable(logAuthRequestFailure('create_dpop_attempt', stage, error));
  }
}
