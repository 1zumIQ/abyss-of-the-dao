import {
  AUTH_FAILURE_ID_HEADER,
  discordAuthStartResponseCodec,
  encodeDiscordAuthStartResponse,
} from '@daoyuan/auth/contracts';
import { NextRequest, NextResponse } from 'next/server';
import {
  authError,
  authServiceUnavailable,
  createOAuthStartErrorResponse,
  defineAuthRoute,
  isDiscordOAuthStartFormRequest,
  readDiscordOAuthRuntimeConfig,
  setOAuthStateCookie,
} from '@/platform/auth/server';
import { startDiscordOAuth, startDiscordOAuthAttempt } from '@daoyuan/auth/wiki/discord-oauth';
import {
  createRuntimeDpopAttemptRepository,
  createRuntimeExternalEmbedAttemptRepository,
} from '@/platform/auth/repositories';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function withoutReferrer(response: NextResponse): NextResponse {
  response.headers.set('Referrer-Policy', 'no-referrer');
  return response;
}

/** Form submissions navigate, so they get the OAuth start page instead of an Auth error. */
export const POST = defineAuthRoute<NextRequest>({
  operation: 'start_discord_oauth',
  attestation: 'browser-write',
  forbidden: (request) => (
    isDiscordOAuthStartFormRequest(request) ? createOAuthStartErrorResponse(403) : authError('FORBIDDEN', 403)
  ),
  unavailable(failureId, request) {
    if (!isDiscordOAuthStartFormRequest(request)) return authServiceUnavailable(failureId);
    const response = createOAuthStartErrorResponse(503);
    response.headers.set(AUTH_FAILURE_ID_HEADER, failureId);
    return response;
  },
  async handler(request, { stage }) {
    const isForm = isDiscordOAuthStartFormRequest(request);
    const config = readDiscordOAuthRuntimeConfig();
    const started = await startDiscordOAuth(request, config, stage);
    if (!started) return isForm ? createOAuthStartErrorResponse(400) : authError('INVALID_REQUEST', 400);
    const { authorizeUrl, stateCookie } = started;
    const response = withoutReferrer(isForm
      ? NextResponse.redirect(authorizeUrl, 303)
      : NextResponse.json(
          discordAuthStartResponseCodec.currentSchema.parse(encodeDiscordAuthStartResponse({ authorizeUrl })),
          { status: 201 },
        ));
    setOAuthStateCookie(
      response,
      config,
      stateCookie.name,
      stateCookie.value,
    );
    return response;
  },
});

export const GET = defineAuthRoute<NextRequest>({
  operation: 'start_discord_attempt',
  async handler(request, { stage }) {
    const config = readDiscordOAuthRuntimeConfig();
    const started = await startDiscordOAuthAttempt(request.nextUrl.searchParams, config, {
      createDpopAttemptRepository: () => createRuntimeDpopAttemptRepository(config.environment),
      createExternalEmbedAttemptRepository: () => createRuntimeExternalEmbedAttemptRepository(config.environment),
    }, stage);
    if (!started) return authError('INVALID_REQUEST', 400);
    const { stateCookie } = started;
    const response = withoutReferrer(NextResponse.redirect(started.authorizeUrl, 302));
    setOAuthStateCookie(
      response,
      config,
      stateCookie.name,
      stateCookie.value,
    );
    return response;
  },
});
