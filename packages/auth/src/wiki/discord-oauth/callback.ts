import 'server-only';

import { readRuntimeFailureFacts } from '@daoyuan/monitoring/failure-phase';
import type { DiscordOAuthRuntimeConfig } from '@daoyuan/auth/wiki/config';
import { createDiscordSessionToken } from '@daoyuan/auth/session/server';
import { createEmbedGrant, type EmbedGrantRepository } from '@daoyuan/auth/wiki/embed-session';
import { completeExternalEmbedAuthAttempt } from '@daoyuan/auth/wiki/external-embed';
import { completeDpopConsumerAttempt, mintDpopConsumerGrant } from '@daoyuan/auth/wiki/dpop-consumer';
import { DiscordProviderError, exchangeDiscordCode } from './discord';
import { readOAuthCallbackContext } from './callback-request';
import { createOAuthCallbackPages } from './callback-response';
import type { OAuthState } from './oauth-state';
import type { DiscordOAuthAttemptRepositories } from './start';

type CallbackFailureStage =
  | 'discord-exchange'
  | 'session-token'
  | 'dpop-config'
  | 'dpop-grant'
  | 'dpop-relay'
  | 'external-relay'
  | 'embed-grant'
  | 'callback-response';

type DiscordOAuthCallbackResult = {
  response: Response;
  stateCookieName?: string;
  sessionToken?: string;
};

type CallbackFailure = Partial<ReturnType<typeof readRuntimeFailureFacts>> & {
  event: 'oauth_callback_failure';
  environment: DiscordOAuthRuntimeConfig['environment'];
  mode: OAuthState['mode'];
  stage: CallbackFailureStage;
  reason: 'operation-failed' | 'attempt-unavailable';
  requestId?: string;
  providerRequest?: DiscordProviderError['request'];
  providerReason?: DiscordProviderError['reason'];
  providerStatus?: number;
};

export async function completeDiscordOAuthCallback(
  request: Request,
  config: DiscordOAuthRuntimeConfig,
  dependencies: DiscordOAuthAttemptRepositories & {
    createEmbedGrantRepository(): EmbedGrantRepository;
    resolveDpopSubject(discordId: string): string;
    reportFailure(facts: CallbackFailure, error?: unknown): void;
    noStoreHeaders: Readonly<Record<string, string>>;
  },
): Promise<DiscordOAuthCallbackResult> {
  const { createOAuthCallbackResponse, createOAuthRecoveryResponse } = createOAuthCallbackPages(dependencies.noStoreHeaders);
  const context = await readOAuthCallbackContext(request, config);
  if (!context) return { response: createOAuthRecoveryResponse(config) };
  const { cookieName, query, state } = context;
  type CallbackOutcome = Readonly<{ result: Parameters<typeof createOAuthCallbackResponse>[2]; sessionToken?: string }>;
  function respond(result: Parameters<typeof createOAuthCallbackResponse>[2], sessionToken?: string): DiscordOAuthCallbackResult {
    return {
      response: createOAuthCallbackResponse(config, state, result),
      stateCookieName: cookieName,
      ...(sessionToken === undefined ? {} : { sessionToken }),
    };
  }
  // The shipped `failed` result cannot identify which operation failed, so the
  // log carries the stage and original exception. The authorization code, state
  // and tokens are credentials and are never logged.
  function reportFailure(
    stage: CallbackFailureStage,
    reason: 'operation-failed' | 'attempt-unavailable' = 'operation-failed',
    error?: unknown,
  ) {
    dependencies.reportFailure({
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

  function completeFailedAttempt(
    attempt: Extract<OAuthState, { mode: 'external' | 'dpop' }>,
    error: 'cancelled' | 'failed',
  ): Promise<boolean> {
    return attempt.mode === 'external'
      ? completeExternalEmbedAuthAttempt(
          attempt.attemptId, { ok: false, error }, dependencies.createExternalEmbedAttemptRepository(),
        )
      : completeDpopConsumerAttempt(
          attempt.attempt, { ok: false, error }, dependencies.createDpopAttemptRepository(),
        );
  }

  async function settle(): Promise<CallbackOutcome> {
    if (query.kind !== 'success') {
      const callbackResult = {
        ok: false as const,
        error: query.kind === 'error' && query.error === 'access_denied'
          ? 'cancelled' as const
          : 'failed' as const,
      };
      if (state.mode === 'external' || state.mode === 'dpop') {
        const relayStage = `${state.mode}-relay` as const;
        try {
          if (!await completeFailedAttempt(state, callbackResult.error)) {
            callbackResult.error = 'failed';
            reportFailure(relayStage, 'attempt-unavailable');
          }
        } catch (error) {
          reportFailure(relayStage, 'operation-failed', error);
          callbackResult.error = 'failed';
        }
      }
      return { result: callbackResult };
    }

    let stage: CallbackFailureStage = 'discord-exchange';
    try {
      const identity = await exchangeDiscordCode(config, { code: query.code, verifier: state.verifier });
      if (state.mode === 'dpop') {
        stage = 'dpop-config';
        const subject = dependencies.resolveDpopSubject(identity.id);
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
            dependencies.createDpopAttemptRepository(),
          );
          if (!completed) reportFailure(stage, 'attempt-unavailable');
        } catch (error) {
          reportFailure(stage, 'operation-failed', error);
        }
        return { result: completed ? { ok: true } : { ok: false, error: 'failed' } };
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
            dependencies.createExternalEmbedAttemptRepository(),
          );
          if (!completed) reportFailure(stage, 'attempt-unavailable');
        } catch (error) {
          reportFailure(stage, 'operation-failed', error);
        }
        return { result: completed ? { ok: true } : { ok: false, error: 'failed' }, sessionToken: created.token };
      }
      stage = 'embed-grant';
      const grant = state.surface === 'embed'
        ? await createEmbedGrant(
          created.token,
          dependencies.createEmbedGrantRepository(),
        )
        : undefined;
      return { result: { ok: true, grant }, sessionToken: created.token };
    } catch (error) {
      reportFailure(stage, 'operation-failed', error);
      if (state.mode === 'external' || state.mode === 'dpop') {
        try {
          await completeFailedAttempt(state, 'failed');
        } catch (error) {
          reportFailure(`${state.mode}-relay`, 'operation-failed', error);
        }
      }
      return { result: { ok: false, error: 'failed' } };
    }
  }

  const outcome = await settle();
  try {
    return respond(outcome.result, outcome.sessionToken);
  } catch (error) {
    // The relay already holds its result; only the page failed.
    reportFailure('callback-response', 'operation-failed', error);
    return respond({ ok: false, error: 'failed' });
  }
}
