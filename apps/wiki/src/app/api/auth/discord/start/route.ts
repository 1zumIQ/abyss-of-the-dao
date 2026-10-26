import {
  AUTH_FAILURE_ID_HEADER,
  discordAuthStartResponseCodec,
  encodeDiscordAuthStartResponse,
} from '@daoyuan/auth/contracts';
import { NextRequest, NextResponse } from 'next/server';
import {
  authError,
  authServiceUnavailable,
  createDiscordAuthorizeUrl,
  createOAuthState,
  createOAuthStartErrorResponse,
  createPkcePair,
  defineAuthRoute,
  isDiscordOAuthStartFormRequest,
  oauthStateCookieName,
  parseDiscordOAuthAttemptStartRequest,
  parseDiscordOAuthStartRequest,
  readDiscordOAuthRuntimeConfig,
  setOAuthStateCookie,
} from '@/platform/auth/server';
import {
  claimExternalEmbedAuthAttempt,
} from '@daoyuan/auth/wiki/external-embed';
import {
  claimDpopConsumerAttempt,
} from '@daoyuan/auth/wiki/dpop-consumer';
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
    stage('parse_request');
    const parsed = await parseDiscordOAuthStartRequest(request, config.authOrigin);
    if (!parsed) return isForm ? createOAuthStartErrorResponse(400) : authError('INVALID_REQUEST', 400);
    stage('create_state');
    const pkce = createPkcePair();
    const oauth = await createOAuthState({ ...parsed, verifier: pkce.verifier }, config);
    const authorizeUrl = createDiscordAuthorizeUrl(config, {
      state: oauth.value.state,
      challenge: pkce.challenge,
    });
    stage('response');
    const response = withoutReferrer(isForm
      ? NextResponse.redirect(authorizeUrl, 303)
      : NextResponse.json(
          discordAuthStartResponseCodec.currentSchema.parse(encodeDiscordAuthStartResponse({ authorizeUrl })),
          { status: 201 },
        ));
    setOAuthStateCookie(
      response,
      config,
      oauthStateCookieName(config, oauth.value.state),
      oauth.token,
    );
    return response;
  },
});

export const GET = defineAuthRoute<NextRequest>({
  operation: 'start_discord_attempt',
  async handler(request, { stage }) {
    const config = readDiscordOAuthRuntimeConfig();
    stage('parse_request');
    const parsed = parseDiscordOAuthAttemptStartRequest(
      request.nextUrl.searchParams,
      config.authOrigin,
    );
    if (!parsed) return authError('INVALID_REQUEST', 400);
    const pkce = createPkcePair();
    stage('claim_attempt');
    const stateInput = parsed.mode === 'dpop'
      ? await claimDpopConsumerAttempt(
          parsed.attemptId,
          createRuntimeDpopAttemptRepository(config.environment),
        ).then((attempt) => attempt
          ? {
              surface: 'embed' as const,
              mode: 'dpop' as const,
              returnTo: '/embed/applause' as const,
              legalVersion: attempt.data.legalVersion,
              attempt,
              verifier: pkce.verifier,
            }
          : null)
      : await claimExternalEmbedAuthAttempt(
          parsed.attemptId,
          createRuntimeExternalEmbedAttemptRepository(config.environment),
        ).then((legalVersion) => legalVersion
          ? { ...parsed, legalVersion, verifier: pkce.verifier }
          : null);
    if (!stateInput) return authError('INVALID_REQUEST', 400);
    stage('create_state');
    const oauth = await createOAuthState(stateInput, config);
    stage('response');
    const response = withoutReferrer(NextResponse.redirect(createDiscordAuthorizeUrl(config, {
      state: oauth.value.state,
      challenge: pkce.challenge,
    }), 302));
    setOAuthStateCookie(
      response,
      config,
      oauthStateCookieName(config, oauth.value.state),
      oauth.token,
    );
    return response;
  },
});
