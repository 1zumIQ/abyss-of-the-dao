import { NextRequest, NextResponse } from 'next/server';
import {
  authServiceUnavailable,
  clearOAuthStateCookie,
  createOAuthCallbackResponse,
  createOAuthRecoveryResponse,
  createDiscordSessionToken,
  exchangeDiscordCode,
  readDiscordOAuthRuntimeConfig,
  readOAuthCallbackContext,
  setPrimarySessionCookie,
} from '@/modules/auth/server';
import {
  createEmbedGrant,
  createRuntimeEmbedGrantRepository,
} from '@/modules/auth/embed-session/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function toNextResponse(response: Response): NextResponse {
  return new NextResponse(response.body, {
    status: response.status,
    headers: response.headers,
  });
}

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
    const response = toNextResponse(createOAuthCallbackResponse(
      config,
      state,
      {
        ok: false,
        error: query.kind === 'error' && query.error === 'access_denied' ? 'cancelled' : 'failed',
      },
    ));
    clearOAuthStateCookie(response, cookieName, config);
    return response;
  }

  try {
    const identity = await exchangeDiscordCode(config, { code: query.code, verifier: state.verifier });
    const created = await createDiscordSessionToken(identity, config);
    const grant = state.surface === 'embed'
      ? await createEmbedGrant(
        created.token,
        createRuntimeEmbedGrantRepository(config.environment),
      )
      : undefined;
    const response = toNextResponse(createOAuthCallbackResponse(config, state, { ok: true, grant }));
    setPrimarySessionCookie(response, created.token, config);
    clearOAuthStateCookie(response, cookieName, config);
    return response;
  } catch {
    const response = toNextResponse(createOAuthCallbackResponse(
      config,
      state,
      { ok: false, error: 'failed' },
    ));
    clearOAuthStateCookie(response, cookieName, config);
    return response;
  }
}
