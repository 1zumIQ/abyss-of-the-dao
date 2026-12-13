import {
  AUTH_FAILURE_ID_HEADER,
  encodeDiscordAuthStartResponse,
} from '@daoyuan/auth/contracts';
import { NextRequest, NextResponse } from 'next/server';
import {
  authError,
  authServiceUnavailable,
  clearOAuthStateCookie,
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
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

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
  handler(request, { stage }) {
    return runPromise(Effect.gen(function* () {
      const isForm = isDiscordOAuthStartFormRequest(request);
      const config = readDiscordOAuthRuntimeConfig();
      const started = yield* portStep(() => startDiscordOAuth(request, config, stage));
      if (!started) return isForm ? createOAuthStartErrorResponse(400) : authError('INVALID_REQUEST', 400);
      const { authorizeUrl, stateCookie } = started;
      const response = withoutReferrer(isForm
        ? NextResponse.redirect(authorizeUrl, 303)
        : NextResponse.json(
            encodeDiscordAuthStartResponse({ authorizeUrl }),
            { status: 201 },
          ));
      setOAuthStateCookie(
        response,
        config,
        stateCookie.name,
        stateCookie.value,
      );
      return response;
    }));
  },
});

export const GET = defineAuthRoute<NextRequest>({
  operation: 'start_discord_attempt',
  handler(request, { stage, fail }) {
    return runPromise(Effect.gen(function* () {
      const config = readDiscordOAuthRuntimeConfig();
      const started = yield* portStep(() => startDiscordOAuthAttempt(request, config, {
        createDpopAttemptRepository: () => createRuntimeDpopAttemptRepository(config.environment),
        createExternalEmbedAttemptRepository: () => createRuntimeExternalEmbedAttemptRepository(config.environment),
      }, stage));
      if (started.kind === 'invalid') return authError('INVALID_REQUEST', 400);
      if (started.kind === 'unsettled') {
        // The claim may have committed and lost only its reply. Keeping the
        // claim token lets this browser's next start of the attempt recover it.
        const failure = fail(started.error);
        const response = new NextResponse(failure.body, failure);
        setOAuthStateCookie(response, config, started.claimCookie.name, started.claimCookie.value);
        return response;
      }
      const { stateCookie } = started;
      const response = withoutReferrer(NextResponse.redirect(started.authorizeUrl, 302));
      setOAuthStateCookie(
        response,
        config,
        stateCookie.name,
        stateCookie.value,
      );
      if (started.claimCookieName) clearOAuthStateCookie(response, config, started.claimCookieName);
      return response;
    }));
  },
});
