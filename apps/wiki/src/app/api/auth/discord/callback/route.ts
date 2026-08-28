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
import {
  completeExternalEmbedAuthAttempt,
  createRuntimeExternalEmbedAttemptRepository,
} from '@/modules/auth/external-embed/server';
import {
  completeDpopConsumerAttempt,
  createRuntimeDpopAttemptRepository,
  mintDpopConsumerGrant,
} from '@/modules/auth/dpop-consumer/server';
import {
  getApplauseAccountIdentifier,
  readApplauseRuntimeConfig,
} from '@/modules/catalog/applause/server';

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
    const callbackResult = {
      ok: false as const,
      error: query.kind === 'error' && query.error === 'access_denied'
        ? 'cancelled' as const
        : 'failed' as const,
    };
    if (state.mode === 'external') {
      try {
        const completed = await completeExternalEmbedAuthAttempt(
          state.attemptId,
          callbackResult,
          createRuntimeExternalEmbedAttemptRepository(config.environment),
        );
        if (!completed) callbackResult.error = 'failed';
      } catch {
        callbackResult.error = 'failed';
      }
    }
    if (state.mode === 'dpop') {
      try {
        const completed = await completeDpopConsumerAttempt(
          state.attempt,
          callbackResult,
          createRuntimeDpopAttemptRepository(config.environment),
        );
        if (!completed) callbackResult.error = 'failed';
      } catch {
        callbackResult.error = 'failed';
      }
    }
    const response = toNextResponse(createOAuthCallbackResponse(
      config,
      state,
      callbackResult,
    ));
    clearOAuthStateCookie(response, cookieName, config);
    return response;
  }

  try {
    const identity = await exchangeDiscordCode(config, { code: query.code, verifier: state.verifier });
    if (state.mode === 'dpop') {
      const applauseConfig = readApplauseRuntimeConfig();
      const subject = getApplauseAccountIdentifier(identity.id, applauseConfig);
      let completed = false;
      try {
        const grant = await mintDpopConsumerGrant(
          state.attempt,
          subject,
          config,
        );
        completed = await completeDpopConsumerAttempt(
          state.attempt,
          { ok: true, grant },
          createRuntimeDpopAttemptRepository(config.environment),
        );
      } catch {
        completed = false;
      }
      const response = toNextResponse(createOAuthCallbackResponse(
        config,
        state,
        completed ? { ok: true } : { ok: false, error: 'failed' },
      ));
      clearOAuthStateCookie(response, cookieName, config);
      return response;
    }
    const created = await createDiscordSessionToken(identity, config, state.legalVersion);
    if (state.mode === 'external') {
      let completed = false;
      try {
        completed = await completeExternalEmbedAuthAttempt(
          state.attemptId,
          { ok: true, sessionToken: created.token },
          createRuntimeExternalEmbedAttemptRepository(config.environment),
        );
      } catch {
        completed = false;
      }
      const response = toNextResponse(createOAuthCallbackResponse(
        config,
        state,
        completed ? { ok: true } : { ok: false, error: 'failed' },
      ));
      setPrimarySessionCookie(response, created.token, config);
      clearOAuthStateCookie(response, cookieName, config);
      return response;
    }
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
    if (state.mode === 'external') {
      try {
        await completeExternalEmbedAuthAttempt(
          state.attemptId,
          { ok: false, error: 'failed' },
          createRuntimeExternalEmbedAttemptRepository(config.environment),
        );
      } catch {
        // The callback page remains fail-closed when the short-lived relay is unavailable.
      }
    }
    if (state.mode === 'dpop') {
      try {
        await completeDpopConsumerAttempt(
          state.attempt,
          { ok: false, error: 'failed' },
          createRuntimeDpopAttemptRepository(config.environment),
        );
      } catch {
        // The callback page remains fail-closed when the short-lived relay is unavailable.
      }
    }
    const response = toNextResponse(createOAuthCallbackResponse(
      config,
      state,
      { ok: false, error: 'failed' },
    ));
    clearOAuthStateCookie(response, cookieName, config);
    return response;
  }
}
