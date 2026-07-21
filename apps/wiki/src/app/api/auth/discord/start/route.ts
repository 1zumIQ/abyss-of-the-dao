import { NextRequest, NextResponse } from 'next/server';
import {
  AUTH_NO_STORE_HEADERS,
  authError,
  authServiceUnavailable,
  createDiscordAuthorizeUrl,
  createOAuthState,
  createPkcePair,
  oauthStateCookieName,
  parseDiscordOAuthStartRequest,
  readDiscordOAuthRuntimeConfig,
  setOAuthStateCookie,
} from '@/modules/auth/server';
import {
  claimExternalEmbedAuthAttempt,
  createRuntimeExternalEmbedAttemptRepository,
} from '@/modules/auth/external-embed/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const config = readDiscordOAuthRuntimeConfig();
    const parsed = parseDiscordOAuthStartRequest(request.nextUrl.searchParams, config.authOrigin);
    if (!parsed) return authError('INVALID_REQUEST', 400);
    const pkce = createPkcePair();
    const oauth = await createOAuthState({
      ...parsed,
      verifier: pkce.verifier,
    }, config);
    if (
      parsed.mode === 'external'
      && !await claimExternalEmbedAuthAttempt(
        parsed.attemptId,
        createRuntimeExternalEmbedAttemptRepository(config.environment),
      )
    ) return authError('INVALID_REQUEST', 400);
    const response = NextResponse.redirect(createDiscordAuthorizeUrl(config, {
      state: oauth.value.state,
      challenge: pkce.challenge,
    }), 302);
    for (const [name, value] of Object.entries(AUTH_NO_STORE_HEADERS)) response.headers.set(name, value);
    response.headers.set('Referrer-Policy', 'no-referrer');
    setOAuthStateCookie(response, oauthStateCookieName(config, oauth.value.state), oauth.token, config);
    return response;
  } catch {
    return authServiceUnavailable();
  }
}
