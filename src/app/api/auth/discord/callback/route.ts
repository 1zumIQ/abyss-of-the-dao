import { NextRequest } from 'next/server';
import { clearOAuthStateCookie, setPrimarySessionCookie } from '@/server/auth/cookies';
import { createOAuthCallbackResponse } from '@/server/auth/callback-response';
import { readDiscordOAuthRuntimeConfig } from '@/server/auth/config';
import { exchangeDiscordCode } from '@/server/auth/discord';
import { createEmbedGrant } from '@/server/auth/embed-grant';
import { decryptOAuthState, oauthStateCookieName } from '@/server/auth/oauth-state';
import { authJson, authServiceUnavailable } from '@/server/auth/response';
import { createDiscordSessionToken } from '@/server/auth/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  let config: ReturnType<typeof readDiscordOAuthRuntimeConfig>;
  try {
    config = readDiscordOAuthRuntimeConfig();
  } catch {
    return authServiceUnavailable();
  }
  const params = request.nextUrl.searchParams;
  const expectedCallbackQuery = new URL(config.callbackUrl).searchParams;
  const oauthParameterNames = new Set(['code', 'state', 'error', 'error_description']);
  if ([...new Set(params.keys())].some((key) => {
    if (oauthParameterNames.has(key)) return false;
    const values = params.getAll(key);
    return values.length !== 1 || expectedCallbackQuery.get(key) !== values[0];
  })) {
    return authJson({ error: 'INVALID_OAUTH_RESPONSE' }, 400);
  }
  const stateValue = params.get('state');
  if (!stateValue || !/^[A-Za-z0-9_-]{32,64}$/u.test(stateValue)) {
    return authJson({ error: 'INVALID_OAUTH_RESPONSE' }, 400);
  }
  const cookieName = oauthStateCookieName(config, stateValue);
  const stateToken = request.cookies.get(cookieName)?.value;
  if (!stateToken) return authJson({ error: 'INVALID_OAUTH_RESPONSE' }, 400);
  let state;
  try {
    state = await decryptOAuthState(stateToken, config);
    if (state.state !== stateValue) throw new Error('OAuth state mismatch');
  } catch {
    return authJson({ error: 'INVALID_OAUTH_RESPONSE' }, 400);
  }

  const error = params.get('error');
  const code = params.get('code');
  if (error || !code) {
    const response = createOAuthCallbackResponse(
      config,
      state,
      { ok: false, error: error === 'access_denied' ? 'cancelled' : 'failed' },
    );
    clearOAuthStateCookie(response, cookieName, config);
    return response;
  }

  try {
    const identity = await exchangeDiscordCode(config, { code, verifier: state.verifier });
    const created = await createDiscordSessionToken(identity, config);
    const grant = state.surface === 'embed'
      ? await createEmbedGrant(created.token, config)
      : undefined;
    const response = createOAuthCallbackResponse(config, state, { ok: true, grant });
    setPrimarySessionCookie(response, created.token, config);
    clearOAuthStateCookie(response, cookieName, config);
    return response;
  } catch {
    const response = createOAuthCallbackResponse(config, state, { ok: false, error: 'failed' });
    clearOAuthStateCookie(response, cookieName, config);
    return response;
  }
}
