import { NextRequest, NextResponse } from 'next/server';
import { readRuntimeFailureFacts } from '@daoyuan/monitoring/failure-phase';
import {
  authServiceUnavailable,
  DiscordProviderError,
  clearOAuthStateCookie,
  createOAuthCallbackResponse,
  createOAuthRecoveryResponse,
  createDiscordSessionToken,
  exchangeDiscordCode,
  readDiscordOAuthRuntimeConfig,
  readOAuthCallbackContext,
  setAuthCookie,
} from '@/platform/auth/server';
import {
  createEmbedGrant,
} from '@daoyuan/auth/wiki/embed-session';
import {
  completeExternalEmbedAuthAttempt,
} from '@daoyuan/auth/wiki/external-embed';
import {
  completeDpopConsumerAttempt,
  mintDpopConsumerGrant,
} from '@daoyuan/auth/wiki/dpop-consumer';
import {
  getApplauseAccountIdentifier,
  readApplauseRuntimeConfig,
} from '@/modules/catalog/applause/server/config';
import { logWikiServerFailure } from '@daoyuan/wiki-observability/server';
import {
  createRuntimeDpopAttemptRepository,
  createRuntimeEmbedGrantRepository,
  createRuntimeExternalEmbedAttemptRepository,
} from '@/platform/auth/repositories';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function toNextResponse(response: Response): NextResponse {
  return new NextResponse(response.body, {
    status: response.status,
    headers: response.headers,
  });
}

type CallbackFailureStage =
  | 'discord-exchange'
  | 'session-token'
  | 'dpop-config'
  | 'dpop-grant'
  | 'dpop-relay'
  | 'external-relay'
  | 'embed-grant'
  | 'callback-response';

export async function GET(request: NextRequest) {
  let config: ReturnType<typeof readDiscordOAuthRuntimeConfig>;
  try {
    config = readDiscordOAuthRuntimeConfig();
  } catch (error) {
    const failureId = logWikiServerFailure({
      event: 'oauth_callback_failure', stage: 'config', reason: 'invalid-config', ...readRuntimeFailureFacts(error),
    }, error);
    return authServiceUnavailable(failureId);
  }
  const context = await readOAuthCallbackContext(request, config);
  if (!context) return createOAuthRecoveryResponse(config);
  const { cookieName, query, state } = context;
  // The shipped `failed` result cannot identify which operation failed, so the
  // log carries the stage and original exception. The authorization code, state
  // and tokens are credentials and are never logged.
  function reportFailure(
    stage: CallbackFailureStage,
    reason: 'operation-failed' | 'attempt-unavailable' = 'operation-failed',
    error?: unknown,
  ) {
    logWikiServerFailure({
      event: 'oauth_callback_failure',
      environment: config.environment,
      mode: state.mode,
      stage,
      reason,
      ...('requestId' in state && state.requestId ? { requestId: state.requestId } : {}),
      ...(error === undefined ? {} : readRuntimeFailureFacts(error)),
      ...(error instanceof DiscordProviderError ? {
        providerRequest: error.request,
        providerReason: error.reason,
        ...(error.providerStatus === undefined ? {} : { providerStatus: error.providerStatus }),
      } : {}),
    }, error);
  }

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
        if (!completed) {
          callbackResult.error = 'failed';
          reportFailure('external-relay', 'attempt-unavailable');
        }
      } catch (error) {
        reportFailure('external-relay', 'operation-failed', error);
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
        if (!completed) {
          callbackResult.error = 'failed';
          reportFailure('dpop-relay', 'attempt-unavailable');
        }
      } catch (error) {
        reportFailure('dpop-relay', 'operation-failed', error);
        callbackResult.error = 'failed';
      }
    }
    const response = toNextResponse(createOAuthCallbackResponse(
      config,
      state,
      callbackResult,
    ));
    clearOAuthStateCookie(response, config, cookieName);
    return response;
  }

  let stage: CallbackFailureStage = 'discord-exchange';
  try {
    const identity = await exchangeDiscordCode(config, { code: query.code, verifier: state.verifier });
    if (state.mode === 'dpop') {
      stage = 'dpop-config';
      const applauseConfig = readApplauseRuntimeConfig();
      const subject = getApplauseAccountIdentifier(identity.id, applauseConfig);
      let completed = false;
      try {
        stage = 'dpop-grant';
        const grant = await mintDpopConsumerGrant(
          state.attempt,
          subject,
          config,
        );
        stage = 'dpop-relay';
        completed = await completeDpopConsumerAttempt(
          state.attempt,
          { ok: true, grant },
          createRuntimeDpopAttemptRepository(config.environment),
        );
        if (!completed) reportFailure(stage, 'attempt-unavailable');
      } catch (error) {
        reportFailure(stage, 'operation-failed', error);
        completed = false;
      }
      stage = 'callback-response';
      const response = toNextResponse(createOAuthCallbackResponse(
        config,
        state,
        completed ? { ok: true } : { ok: false, error: 'failed' },
      ));
      clearOAuthStateCookie(response, config, cookieName);
      return response;
    }
    stage = 'session-token';
    const created = await createDiscordSessionToken(identity, config, state.legalVersion);
    if (state.mode === 'external') {
      let completed = false;
      try {
        stage = 'external-relay';
        completed = await completeExternalEmbedAuthAttempt(
          state.attemptId,
          { ok: true, sessionToken: created.token },
          createRuntimeExternalEmbedAttemptRepository(config.environment),
        );
        if (!completed) reportFailure(stage, 'attempt-unavailable');
      } catch (error) {
        reportFailure(stage, 'operation-failed', error);
        completed = false;
      }
      stage = 'callback-response';
      const response = toNextResponse(createOAuthCallbackResponse(
        config,
        state,
        completed ? { ok: true } : { ok: false, error: 'failed' },
      ));
      setAuthCookie(response, config, 'primary', created.token);
      clearOAuthStateCookie(response, config, cookieName);
      return response;
    }
    stage = 'embed-grant';
    const grant = state.surface === 'embed'
      ? await createEmbedGrant(
        created.token,
        createRuntimeEmbedGrantRepository(config.environment),
      )
      : undefined;
    stage = 'callback-response';
    const response = toNextResponse(createOAuthCallbackResponse(config, state, { ok: true, grant }));
    setAuthCookie(response, config, 'primary', created.token);
    clearOAuthStateCookie(response, config, cookieName);
    return response;
  } catch (error) {
    reportFailure(stage, 'operation-failed', error);
    if (state.mode === 'external') {
      try {
        await completeExternalEmbedAuthAttempt(
          state.attemptId,
          { ok: false, error: 'failed' },
          createRuntimeExternalEmbedAttemptRepository(config.environment),
        );
      } catch (error) {
        reportFailure('external-relay', 'operation-failed', error);
      }
    }
    if (state.mode === 'dpop') {
      try {
        await completeDpopConsumerAttempt(
          state.attempt,
          { ok: false, error: 'failed' },
          createRuntimeDpopAttemptRepository(config.environment),
        );
      } catch (error) {
        reportFailure('dpop-relay', 'operation-failed', error);
      }
    }
    const response = toNextResponse(createOAuthCallbackResponse(
      config,
      state,
      { ok: false, error: 'failed' },
    ));
    clearOAuthStateCookie(response, config, cookieName);
    return response;
  }
}
