import {
  encodeExternalAuthAttemptCreateResponse,
  externalAuthAttemptCreateResponseCodec,
} from '@daoyuan/auth/contracts';
import { evaluateApplauseWriteBrowserAttestation } from '@/modules/catalog/applause/server';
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
} from '@/modules/auth/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (!evaluateApplauseWriteBrowserAttestation(request).ok) {
    return authError('FORBIDDEN', 403);
  }
  try {
    const config = readDiscordOAuthRuntimeConfig();
    const parsed = await parseExternalAuthAttemptCreateRequest(request);
    if (!parsed) return authError('INVALID_REQUEST', 400);
    const attempt = await createExternalEmbedAuthAttempt(
      parsed.returnTo,
      parsed.legalVersion,
      config.authOrigin,
      createRuntimeExternalEmbedAttemptRepository(config.environment),
    );
    const body = encodeExternalAuthAttemptCreateResponse(attempt);
    return Response.json(externalAuthAttemptCreateResponseCodec.currentSchema.parse(body), {
      status: 201,
      headers: AUTH_NO_STORE_HEADERS,
    });
  } catch {
    return authServiceUnavailable();
  }
}
