import { NextRequest } from 'next/server';
import { clearOAuthStateCookie, setPrimarySessionCookie } from '@/server/auth/cookies';
import {
  createOAuthCallbackResponse,
  createOAuthRecoveryResponse,
} from '@/server/auth/callback-response';
import { readOAuthCallbackContext } from '@/server/auth/callback-request';
import { readDiscordOAuthRuntimeConfig } from '@/server/auth/config';
import { exchangeDiscordCode } from '@/server/auth/discord';
import { createEmbedGrant } from '@/server/auth/embed-grant';
import { authServiceUnavailable } from '@/server/auth/response';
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
  const context = await readOAuthCallbackContext(request, config);
  if (!context) return createOAuthRecoveryResponse(config);
  const { cookieName, query, state } = context;

  if (query.kind !== 'success') {
    const response = createOAuthCallbackResponse(
      config,
      state,
      {
        ok: false,
        error: query.kind === 'error' && query.error === 'access_denied' ? 'cancelled' : 'failed',
      },
    );
    clearOAuthStateCookie(response, cookieName, config);
    return response;
  }

  try {
    const identity = await exchangeDiscordCode(config, { code: query.code, verifier: state.verifier });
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
