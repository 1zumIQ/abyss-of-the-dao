import {
  encodeExternalAuthAttemptCreateResponse,
  externalAuthAttemptCreateResponseCodec,
} from '@daoyuan/auth/contracts';
import { evaluateBrowserWriteAttestation } from '@/platform/http/server';
import {
  createExternalEmbedAuthAttempt,
  createRuntimeExternalEmbedAttemptRepository,
  parseExternalAuthAttemptCreateRequest,
} from '@/modules/auth/external-embed/server';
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
    const parsed = await parseExternalAuthAttemptCreateRequest(request);
    if (!parsed) return authError('INVALID_REQUEST', 400);
    stage = 'create_attempt';
    const attempt = await createExternalEmbedAuthAttempt(
      parsed.returnTo,
      parsed.legalVersion,
      config.authOrigin,
      createRuntimeExternalEmbedAttemptRepository(config.environment),
    );
    stage = 'response';
    const body = encodeExternalAuthAttemptCreateResponse(attempt);
    return Response.json(externalAuthAttemptCreateResponseCodec.currentSchema.parse(body), {
      status: 201,
      headers: AUTH_NO_STORE_HEADERS,
    });
  } catch (error) {
    return authServiceUnavailable(logAuthRequestFailure('create_external_embed_attempt', stage, error));
  }
}
