import {
  dpopAttemptCreateResponseCodec,
  encodeDpopAttemptCreateResponse,
} from '@daoyuan/auth/contracts';
import {
  createDpopConsumerAttempt,
  createRuntimeDpopAttemptRepository,
  parseDpopAttemptCreateRequest,
} from '@/modules/auth/dpop-consumer/server';
import {
  authError,
  defineAuthRoute,
  readDiscordOAuthRuntimeConfig,
} from '@/modules/auth/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = defineAuthRoute({
  operation: 'create_dpop_attempt',
  attestation: 'browser-write',
  async handler(request, { stage }) {
    const config = readDiscordOAuthRuntimeConfig();
    stage('parse_request');
    const parsed = await parseDpopAttemptCreateRequest(request);
    if (!parsed) return authError('INVALID_REQUEST', 400);
    stage('create_attempt');
    const attempt = await createDpopConsumerAttempt(
      parsed,
      config.authOrigin,
      createRuntimeDpopAttemptRepository(config.environment),
    );
    stage('response');
    const body = encodeDpopAttemptCreateResponse(attempt);
    return Response.json(dpopAttemptCreateResponseCodec.currentSchema.parse(body), { status: 201 });
  },
});
