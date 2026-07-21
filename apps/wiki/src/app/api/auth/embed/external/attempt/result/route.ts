import { NextResponse } from 'next/server';
import {
  encodeExternalAuthAttemptResultResponse,
  externalAuthAttemptResultResponseCodec,
  type ExternalAuthAttemptResultResponse,
} from '@daoyuan/auth/contracts';
import { evaluateApplauseWriteBrowserAttestation } from '@/modules/catalog/applause/server';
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
  if (!evaluateApplauseWriteBrowserAttestation(request).ok) {
    return authError('FORBIDDEN', 403);
  }
  try {
    const config = readAuthSessionRuntimeConfig();
    const parsed = await parseExternalAuthAttemptResultRequest(request);
    if (!parsed) return authError('INVALID_REQUEST', 400);
    const polled = await pollExternalEmbedAuthAttempt(
      parsed.attemptId,
      parsed.pollSecret,
      createRuntimeExternalEmbedAttemptRepository(config.environment),
    );
    if (polled.kind === 'invalid') return authError('UNAUTHORIZED', 401);
    if (polled.kind === 'pending') return resultJson({ status: 'pending' });
    if (!polled.result.ok) return resultJson({ status: polled.result.error });

    await decryptDiscordSessionToken(polled.result.sessionToken, config);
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
  } catch {
    return authServiceUnavailable();
  }
}
