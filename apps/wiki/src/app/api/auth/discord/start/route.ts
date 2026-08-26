import {
  discordAuthStartResponseCodec,
  encodeDiscordAuthStartResponse,
} from '@daoyuan/auth/contracts';
import { NextRequest, NextResponse } from 'next/server';
import { evaluateApplauseWriteBrowserAttestation } from '@/modules/catalog/applause/server';
import {
  AUTH_NO_STORE_HEADERS,
  authError,
  authServiceUnavailable,
  createDiscordAuthorizeUrl,
  createOAuthState,
  createPkcePair,
  oauthStateCookieName,
  parseDiscordOAuthAttemptStartRequest,
  parseDiscordOAuthStartRequest,
  readDiscordOAuthRuntimeConfig,
  setOAuthStateCookie,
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
  if (!evaluateApplauseWriteBrowserAttestation(request).ok) {
    return authError('FORBIDDEN', 403);
  }
  try {
    const config = readDiscordOAuthRuntimeConfig();
    const parsed = await parseDiscordOAuthStartRequest(request, config.authOrigin);
    if (!parsed) return authError('INVALID_REQUEST', 400);
    const pkce = createPkcePair();
    const oauth = await createOAuthState({ ...parsed, verifier: pkce.verifier }, config);
    const authorizeUrl = createDiscordAuthorizeUrl(config, {
      state: oauth.value.state,
      challenge: pkce.challenge,
    });
    const body = encodeDiscordAuthStartResponse({ authorizeUrl });
    const response = NextResponse.json(
      discordAuthStartResponseCodec.currentSchema.parse(body),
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
  } catch {
    return authServiceUnavailable();
  }
}

export async function GET(request: NextRequest) {
  try {
    const config = readDiscordOAuthRuntimeConfig();
    const parsed = parseDiscordOAuthAttemptStartRequest(
      request.nextUrl.searchParams,
      config.authOrigin,
    );
    if (!parsed) return authError('INVALID_REQUEST', 400);
    const pkce = createPkcePair();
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
    const oauth = await createOAuthState(stateInput, config);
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
  } catch {
    return authServiceUnavailable();
  }
}
