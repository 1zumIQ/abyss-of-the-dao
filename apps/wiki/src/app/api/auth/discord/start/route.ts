import {
  AUTH_FAILURE_ID_HEADER,
  discordAuthStartResponseCodec,
  encodeDiscordAuthStartResponse,
} from '@daoyuan/auth/contracts';
import { NextRequest, NextResponse } from 'next/server';
import { evaluateBrowserWriteAttestation } from '@/platform/http/server';
import {
  AUTH_NO_STORE_HEADERS,
  authError,
  authServiceUnavailable,
  createDiscordAuthorizeUrl,
  createOAuthState,
  createOAuthStartErrorResponse,
  createPkcePair,
  isDiscordOAuthStartFormRequest,
  oauthStateCookieName,
  parseDiscordOAuthAttemptStartRequest,
  parseDiscordOAuthStartRequest,
  readDiscordOAuthRuntimeConfig,
  setOAuthStateCookie,
  logAuthRequestFailure,
} from '@/modules/auth/server';
import {
  claimExternalEmbedAuthAttempt,
  createRuntimeExternalEmbedAttemptRepository,
} from '@/modules/auth/external-embed/server';
import {
  claimDpopConsumerAttempt,
  createRuntimeDpopAttemptRepository,
} from '@/modules/auth/dpop-consumer/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function applyOAuthStartHeaders(response: NextResponse): void {
  for (const [name, value] of Object.entries(AUTH_NO_STORE_HEADERS)) {
    response.headers.set(name, value);
  }
  response.headers.set('Referrer-Policy', 'no-referrer');
}

export async function POST(request: NextRequest) {
  const isForm = isDiscordOAuthStartFormRequest(request);
  if (!evaluateBrowserWriteAttestation(request).ok) {
    return isForm ? createOAuthStartErrorResponse(403) : authError('FORBIDDEN', 403);
  }
  let stage = 'config';
  try {
    const config = readDiscordOAuthRuntimeConfig();
    stage = 'parse_request';
    const parsed = await parseDiscordOAuthStartRequest(request, config.authOrigin);
    if (!parsed) return isForm ? createOAuthStartErrorResponse(400) : authError('INVALID_REQUEST', 400);
    stage = 'create_state';
    const pkce = createPkcePair();
    const oauth = await createOAuthState({ ...parsed, verifier: pkce.verifier }, config);
    const authorizeUrl = createDiscordAuthorizeUrl(config, {
      state: oauth.value.state,
      challenge: pkce.challenge,
    });
    stage = 'response';
    const response = isForm
      ? NextResponse.redirect(authorizeUrl, 303)
      : NextResponse.json(
          discordAuthStartResponseCodec.currentSchema.parse(encodeDiscordAuthStartResponse({ authorizeUrl })),
          { status: 201 },
        );
    applyOAuthStartHeaders(response);
    setOAuthStateCookie(
      response,
      oauthStateCookieName(config, oauth.value.state),
      oauth.token,
      config,
    );
    return response;
  } catch (error) {
    const failureId = logAuthRequestFailure('start_discord_oauth', stage, error);
    if (!isForm) return authServiceUnavailable(failureId);
    const response = createOAuthStartErrorResponse(503);
    response.headers.set(AUTH_FAILURE_ID_HEADER, failureId);
    return response;
  }
}

export async function GET(request: NextRequest) {
  let stage = 'config';
  try {
    const config = readDiscordOAuthRuntimeConfig();
    stage = 'parse_request';
    const parsed = parseDiscordOAuthAttemptStartRequest(
      request.nextUrl.searchParams,
      config.authOrigin,
    );
    if (!parsed) return authError('INVALID_REQUEST', 400);
    const pkce = createPkcePair();
    stage = 'claim_attempt';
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
    stage = 'create_state';
    const oauth = await createOAuthState(stateInput, config);
    stage = 'response';
    const response = NextResponse.redirect(createDiscordAuthorizeUrl(config, {
      state: oauth.value.state,
      challenge: pkce.challenge,
    }), 302);
    applyOAuthStartHeaders(response);
    setOAuthStateCookie(
      response,
      oauthStateCookieName(config, oauth.value.state),
      oauth.token,
      config,
    );
    return response;
  } catch (error) {
    return authServiceUnavailable(logAuthRequestFailure('start_discord_attempt', stage, error));
  }
}
