import { NextResponse } from 'next/server';
import {
  encodeExternalAuthAttemptResultResponse,
  externalAuthAttemptResultResponseCodec,
  type ExternalAuthAttemptResultResponse,
} from '@daoyuan/auth/contracts';
import { evaluateBrowserWriteAttestation } from '@/platform/http/server';
import {
  createRuntimeExternalEmbedAttemptRepository,
  parseExternalAuthAttemptResultRequest,
  pollExternalEmbedAuthAttempt,
} from '@/modules/auth/external-embed/server';
import {
  AUTH_NO_STORE_HEADERS,
  authError,
  authServiceUnavailable,
  decryptDiscordSessionToken,
  readAuthSessionRuntimeConfig,
  setEmbedSessionCookie,
  logAuthRequestFailure,
} from '@/modules/auth/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function resultJson(result: ExternalAuthAttemptResultResponse): Response {
  const body = encodeExternalAuthAttemptResultResponse(result);
  return Response.json(externalAuthAttemptResultResponseCodec.currentSchema.parse(body), {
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
    const parsed = await parseExternalAuthAttemptResultRequest(request);
    if (!parsed) return authError('INVALID_REQUEST', 400);
    stage = 'poll_attempt';
    const polled = await pollExternalEmbedAuthAttempt(
      parsed.attemptId,
      parsed.pollSecret,
      createRuntimeExternalEmbedAttemptRepository(config.environment),
    );
    stage = 'response';
    if (polled.kind === 'invalid') return authError('UNAUTHORIZED', 401);
    if (polled.kind === 'pending') return resultJson({ status: 'pending' });
    if (!polled.result.ok) return resultJson({ status: polled.result.error });

    stage = 'verify_session';
    await decryptDiscordSessionToken(polled.result.sessionToken, config);
    stage = 'response';
    const response = new NextResponse(
      JSON.stringify(encodeExternalAuthAttemptResultResponse({ status: 'succeeded' })),
      {
        status: 200,
        headers: {
          ...AUTH_NO_STORE_HEADERS,
          'Content-Type': 'application/json',
        },
      },
    );
    setEmbedSessionCookie(response, polled.result.sessionToken, config);
    return response;
  } catch (error) {
    return authServiceUnavailable(logAuthRequestFailure('poll_external_embed_attempt', stage, error));
  }
}
