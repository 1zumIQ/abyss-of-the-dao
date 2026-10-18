import {
  dpopAttemptCreateResponseCodec,
  encodeDpopAttemptCreateResponse,
} from '@daoyuan/auth/contracts';
import {
  createDpopConsumerAttempt,
  createRuntimeDpopAttemptRepository,
  parseDpopAttemptCreateRequest,
} from '@/modules/auth/dpop-consumer/server';
import { evaluateApplauseWriteBrowserAttestation } from '@/modules/catalog/applause/server';
import {
  AUTH_NO_STORE_HEADERS,
  authError,
  authServiceUnavailable,
  readDiscordOAuthRuntimeConfig,
} from '@/modules/auth/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (!evaluateApplauseWriteBrowserAttestation(request).ok) {
    return authError('FORBIDDEN', 403);
  }
  try {
    const config = readDiscordOAuthRuntimeConfig();
    const parsed = await parseDpopAttemptCreateRequest(request);
    if (!parsed) return authError('INVALID_REQUEST', 400);
    const attempt = await createDpopConsumerAttempt(
      parsed,
      config.authOrigin,
      createRuntimeDpopAttemptRepository(config.environment),
    );
    const body = encodeDpopAttemptCreateResponse(attempt);
    return Response.json(dpopAttemptCreateResponseCodec.currentSchema.parse(body), {
      status: 201,
      headers: AUTH_NO_STORE_HEADERS,
    });
  } catch {
    return authServiceUnavailable();
  }
}
