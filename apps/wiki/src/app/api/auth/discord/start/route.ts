import { NextRequest, NextResponse } from 'next/server';
import {
  isAuthRequestId,
  isAuthSurface,
  isAuthWindowMode,
  type AuthSurface,
  type AuthWindowMode,
} from '@/modules/auth/contracts';
import {
  AUTH_NO_STORE_HEADERS,
  authJson,
  authServiceUnavailable,
  createDiscordAuthorizeUrl,
  createOAuthState,
  createPkcePair,
  normalizeAuthReturnTo,
  oauthStateCookieName,
  readDiscordOAuthRuntimeConfig,
  setOAuthStateCookie,
} from '@/modules/auth/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function parseSurface(value: string | null): AuthSurface | null {
  return isAuthSurface(value) ? value : null;
}

function parseMode(value: string | null): AuthWindowMode | null {
  return isAuthWindowMode(value) ? value : null;
}

function parseRequestId(value: string | null): string | null {
  return isAuthRequestId(value) ? value : null;
}

export async function GET(request: NextRequest) {
  try {
    const config = readDiscordOAuthRuntimeConfig();
    const params = request.nextUrl.searchParams;
    if ([...params.keys()].some((key) => !['mode', 'surface', 'returnTo', 'requestId'].includes(key))) {
      return authJson({ error: 'INVALID_REQUEST' }, 400);
    }
    const surface = parseSurface(params.get('surface'));
    const mode = parseMode(params.get('mode'));
    const requestIdValue = params.get('requestId');
    const requestId = parseRequestId(requestIdValue);
    const returnTo = normalizeAuthReturnTo(params.get('returnTo'), config.authOrigin);
    if (
      !surface
      || !mode
      || !returnTo
      || (requestIdValue !== null && !requestId)
      || (surface === 'embed' && (mode !== 'popup' || !requestId))
    ) {
      return authJson({ error: 'INVALID_REQUEST' }, 400);
    }
    const pkce = createPkcePair();
    const oauth = await createOAuthState({
      surface,
      mode,
      returnTo,
      verifier: pkce.verifier,
      ...(requestId ? { requestId } : {}),
    }, config);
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
