import 'server-only';

import { readRuntimeFailureFacts, serializeFailure } from '@daoyuan/monitoring/failure-phase';
import type { DiscordOAuthRuntimeConfig } from '@daoyuan/auth/wiki/config';
import { createDiscordSessionToken } from '@daoyuan/auth/session/server';
import { createEmbedGrant, type EmbedGrantRepository } from '@daoyuan/auth/wiki/embed-session';
import {
  completeExternalEmbedAuthAttempt,
  holdsExternalEmbedAuthCompletion,
} from '@daoyuan/auth/wiki/external-embed';
import {
  completeDpopConsumerAttempt,
  holdsDpopConsumerCompletion,
  mintDpopConsumerGrant,
} from '@daoyuan/auth/wiki/dpop-consumer';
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

/**
 * How a relay write that threw was settled: the attempt holds the success
 * (`delivered`), the attempt now holds `failed` (`failed`), or the store proves
 * neither (`unconfirmed`).
 */
type RelayOutcome = 'delivered' | 'failed' | 'unconfirmed';

/** One relay's writes and read-back for a successful completion. */
type SuccessRelay = Readonly<{
  /** Stores the success; false when the attempt is not `started`. */
  complete(): Promise<boolean>;
  /** Stores `failed`; false when the attempt is not `started`. */
  fail(): Promise<boolean>;
  /** Whether the attempt holds the success. */
  holds(): Promise<boolean>;
}>;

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
  /** The token endpoint's OAuth error code, so `invalid_request` and `invalid_grant` stay apart. */
  providerError?: DiscordProviderError['providerError'];
  relayOutcome?: RelayOutcome;
};

/**
 * Store clients may echo their request in an error: the Upstash client appends
 * the whole command, so a failed relay write would carry the grant or session
 * token it stored. An error that mentions a credential is reported as a copy
 * keeping its name and its message with every credential replaced, without
 * stack, properties or causes.
 */
function withoutCredentials(error: unknown, credentials: readonly string[]): unknown {
  const serialized = serializeFailure(error);
  const text = JSON.stringify(serialized);
  const present = credentials.filter((credential) => text.includes(credential));
  if (present.length === 0) return error;
  const copy = new Error(present.reduce(
    (message, credential) => message.replaceAll(credential, '[Redacted]'),
    serialized.message,
  ));
  copy.name = serialized.name;
  return copy;
}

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
  const {
    createOAuthCallbackResponse,
    createOAuthRecoveryResponse,
    createOAuthUnconfirmedRelayResponse,
  } = createOAuthCallbackPages(dependencies.noStoreHeaders);
  const context = await readOAuthCallbackContext(request, config);
  if (!context) return { response: createOAuthRecoveryResponse(config) };
  const { cookieName, query, state } = context;
  type CallbackResult = Parameters<typeof createOAuthCallbackResponse>[2] | 'unconfirmed';
  type CallbackOutcome = Readonly<{ result: CallbackResult; sessionToken?: string }>;
  function respond(result: CallbackResult, sessionToken?: string): DiscordOAuthCallbackResult {
    return {
      response: result === 'unconfirmed'
        ? createOAuthUnconfirmedRelayResponse()
        : createOAuthCallbackResponse(config, state, result),
      stateCookieName: cookieName,
      ...(sessionToken === undefined ? {} : { sessionToken }),
    };
  }
  // The authorization code, state, verifier, attempt and tokens are credentials
  // and are never logged; tokens join this list as the callback creates them.
  const credentials = [
    state.state,
    state.verifier,
    ...(query.kind === 'success' ? [query.code] : []),
    ...(state.mode === 'external' ? [state.attemptId] : []),
    ...(state.mode === 'dpop' ? [state.attempt.data.attemptId] : []),
  ];
  // The shipped `failed` result cannot identify which operation failed, so the
  // log carries the stage and original exception.
  function reportFailure(
    stage: CallbackFailureStage,
    reason: 'operation-failed' | 'attempt-unavailable' = 'operation-failed',
    thrown?: unknown,
    relayOutcome?: RelayOutcome,
  ) {
    const error = thrown === undefined ? undefined : withoutCredentials(thrown, credentials);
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
        ...(error.providerError === undefined ? {} : { providerError: error.providerError }),
      } : {}),
      ...(relayOutcome === undefined ? {} : { relayOutcome }),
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

  // A success write that throws may or may not have committed, and the polling
  // frame acts on whatever the attempt holds, so the page claims an outcome only
  // after settling it. Every completion is a compare-and-set from `started`.
  // Winning the `failed` completion proves the success never committed and now
  // never can, so page and poll both report the failure. Losing it means the
  // attempt left `started`; a read-back holding the success proves the write
  // committed, and the poll delivers it once. Otherwise the poll may already
  // have consumed the success, the attempt may have expired, or the store failed
  // again, and the page says the outcome is unconfirmed instead of inventing one.
  async function relaySuccess(
    stage: 'dpop-relay' | 'external-relay',
    relay: SuccessRelay,
  ): Promise<CallbackResult> {
    let writeError: unknown;
    try {
      if (await relay.complete()) return { ok: true };
      reportFailure(stage, 'attempt-unavailable');
      return { ok: false, error: 'failed' };
    } catch (error) {
      writeError = error;
    }
    let outcome: RelayOutcome = 'unconfirmed';
    let settleError: unknown;
    try {
      if (await relay.fail()) outcome = 'failed';
      else if (await relay.holds()) outcome = 'delivered';
    } catch (error) {
      settleError = error;
    }
    reportFailure(stage, 'operation-failed', writeError, outcome);
    if (settleError !== undefined) reportFailure(stage, 'operation-failed', settleError, outcome);
    if (outcome === 'unconfirmed') return 'unconfirmed';
    return outcome === 'delivered' ? { ok: true } : { ok: false, error: 'failed' };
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
        stage = 'dpop-grant';
        const grant = await mintDpopConsumerGrant(state.attempt, subject, config);
        credentials.push(grant);
        const completion = { ok: true as const, grant };
        const { attempt } = state;
        return {
          result: await relaySuccess('dpop-relay', {
            complete: () => completeDpopConsumerAttempt(
              attempt, completion, dependencies.createDpopAttemptRepository(),
            ),
            fail: () => completeFailedAttempt(state, 'failed'),
            holds: () => holdsDpopConsumerCompletion(
              attempt, completion, dependencies.createDpopAttemptRepository(),
            ),
          }),
        };
      }
      stage = 'session-token';
      const created = await createDiscordSessionToken(identity, config, state.legalVersion);
      credentials.push(created.token);
      if (state.mode === 'external') {
        const completion = { ok: true as const, sessionToken: created.token };
        const { attemptId } = state;
        // The first-party Cookie is issued whatever the relay outcome.
        return {
          result: await relaySuccess('external-relay', {
            complete: () => completeExternalEmbedAuthAttempt(
              attemptId, completion, dependencies.createExternalEmbedAttemptRepository(),
            ),
            fail: () => completeFailedAttempt(state, 'failed'),
            holds: () => holdsExternalEmbedAuthCompletion(
              attemptId, completion, dependencies.createExternalEmbedAttemptRepository(),
            ),
          }),
          sessionToken: created.token,
        };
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
