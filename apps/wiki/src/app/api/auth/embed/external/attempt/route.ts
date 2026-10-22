import {
  encodeExternalAuthAttemptCreateResponse,
  externalAuthAttemptCreateResponseCodec,
} from '@daoyuan/auth/contracts';
import {
  createExternalEmbedAuthAttempt,
  createRuntimeExternalEmbedAttemptRepository,
  parseExternalAuthAttemptCreateRequest,
} from '@/modules/auth/external-embed/server';
import {
  authError,
  defineAuthRoute,
  readDiscordOAuthRuntimeConfig,
} from '@/modules/auth/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = defineAuthRoute({
  operation: 'create_external_embed_attempt',
  attestation: 'browser-write',
  async handler(request, { stage }) {
    const config = readDiscordOAuthRuntimeConfig();
    stage('parse_request');
    const parsed = await parseExternalAuthAttemptCreateRequest(request);
    if (!parsed) return authError('INVALID_REQUEST', 400);
    stage('create_attempt');
    const attempt = await createExternalEmbedAuthAttempt(
      parsed.returnTo,
      parsed.legalVersion,
      config.authOrigin,
      createRuntimeExternalEmbedAttemptRepository(config.environment),
    );
    stage('response');
    const body = encodeExternalAuthAttemptCreateResponse(attempt);
    return Response.json(externalAuthAttemptCreateResponseCodec.currentSchema.parse(body), { status: 201 });
  },
});
