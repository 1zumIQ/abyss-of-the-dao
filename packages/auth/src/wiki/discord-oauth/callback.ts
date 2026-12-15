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
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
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

/**
 * What the store holds for an attempt whose completion was refused because it
 * was no longer `started`: `missing` once its TTL removed it or a poll
 * consumed its result, `completed` when another completion settled it first,
 * and `unreadable` when the read failed or decoded nothing.
 */
type AttemptState = 'missing' | 'created' | 'started' | 'completed' | 'unreadable';

/** One relay's writes and read-back for a successful completion. */
type SuccessRelay = Readonly<{
  /** Stores the success; false when the attempt is not `started`. */
  complete: Effect.Effect<boolean, unknown>;
  /** Stores `failed`; false when the attempt is not `started`. */
  fail: Effect.Effect<boolean, unknown>;
  /** Whether the attempt holds the success. */
  holds: Effect.Effect<boolean, unknown>;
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
  attemptState?: AttemptState;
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

export const completeDiscordOAuthCallback = Effect.fn('auth.complete-discord-oauth-callback')(function* (
  request: Request,
  config: DiscordOAuthRuntimeConfig,
  dependencies: DiscordOAuthAttemptRepositories & {
    createEmbedGrantRepository(): EmbedGrantRepository;
    resolveDpopSubject(discordId: string): string;
    reportFailure(facts: CallbackFailure, error?: unknown): void;
    /** An expected outcome, counted in logs but not reported as a failure. */
    reportWarning(facts: CallbackFailure): void;
    noStoreHeaders: Readonly<Record<string, string>>;
  },
): Effect.fn.Return<DiscordOAuthCallbackResult, unknown> {
  const {
    createOAuthCallbackResponse,
    createOAuthRecoveryResponse,
    createOAuthUnconfirmedRelayResponse,
  } = createOAuthCallbackPages(dependencies.noStoreHeaders);
  const context = yield* readOAuthCallbackContext(request, config);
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
  function callbackFailure(
    stage: CallbackFailureStage,
    reason: 'operation-failed' | 'attempt-unavailable',
    error?: unknown,
    relayOutcome?: RelayOutcome,
  ): CallbackFailure {
    return {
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
    };
  }

  function reportFailure(
    stage: CallbackFailureStage,
    reason: 'operation-failed' | 'attempt-unavailable' = 'operation-failed',
    thrown?: unknown,
    relayOutcome?: RelayOutcome,
  ) {
    const error = thrown === undefined ? undefined : withoutCredentials(thrown, credentials);
    dependencies.reportFailure(callbackFailure(stage, reason, error, relayOutcome), error);
  }

  /**
   * A completion the store refused because the attempt was no longer
   * `started`. The callback page answers it as a failed sign-in either way,
   * and the polling frame then reads the attempt as invalid and offers a new
   * one. An attempt that expired, whose TTL runs from its creation in the
   * frame, or that another completion already settled is an expected outcome
   * and only counted; any other state is reported (#1198).
   */
  const reportUnavailable = Effect.fn('auth.oauth-callback.report-unavailable')(function* (
    attempt: Extract<OAuthState, { mode: 'external' | 'dpop' }>,
  ) {
    const stage = `${attempt.mode}-relay` as const;
    const attemptState = yield* readAttemptState(attempt);
    const facts = { ...callbackFailure(stage, 'attempt-unavailable'), attemptState };
    if (attemptState === 'missing' || attemptState === 'completed') dependencies.reportWarning(facts);
    else dependencies.reportFailure(facts);
  });

  function readAttemptState(attempt: Extract<OAuthState, { mode: 'external' | 'dpop' }>): Effect.Effect<AttemptState> {
    const read: Effect.Effect<Readonly<{ status: AttemptState }> | null, unknown> = attempt.mode === 'external'
      ? portStep(() => dependencies.createExternalEmbedAttemptRepository().read(attempt.attemptId))
      : portStep(() => dependencies.createDpopAttemptRepository().read(attempt.attempt.data.attemptId));
    return read.pipe(
      Effect.map((stored): AttemptState => stored?.status ?? 'missing'),
      // The read only classifies a refusal the callback already answers.
      Effect.orElseSucceed((): AttemptState => 'unreadable'),
    );
  }

  /**
   * Opens a repository when the step runs, so a factory that throws (missing
   * Redis config) fails that step instead of the operation that builds it.
   */
  function openRepository<Repository>(open: () => Repository): Effect.Effect<Repository, unknown> {
    return Effect.try({ try: open, catch: (cause) => cause });
  }

  function completeFailedAttempt(
    attempt: Extract<OAuthState, { mode: 'external' | 'dpop' }>,
    error: 'cancelled' | 'failed',
  ): Effect.Effect<boolean, unknown> {
    return portStep(() => (attempt.mode === 'external'
      ? completeExternalEmbedAuthAttempt(
          attempt.attemptId, { ok: false, error }, dependencies.createExternalEmbedAttemptRepository(),
        )
      : completeDpopConsumerAttempt(
          attempt.attempt, { ok: false, error }, dependencies.createDpopAttemptRepository(),
        )));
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
  const relaySuccess = Effect.fn('auth.oauth-callback.relay-success')(function* (
    stage: 'dpop-relay' | 'external-relay',
    relay: SuccessRelay & Readonly<{ attempt: Extract<OAuthState, { mode: 'external' | 'dpop' }> }>,
  ): Effect.fn.Return<CallbackResult> {
    const written = yield* Effect.result(relay.complete);
    if (written._tag === 'Success') {
      if (written.success) return { ok: true };
      yield* reportUnavailable(relay.attempt);
      return { ok: false, error: 'failed' };
    }
    const settled = yield* Effect.result(Effect.gen(function* () {
      if (yield* relay.fail) return 'failed' as const;
      return (yield* relay.holds) ? 'delivered' as const : 'unconfirmed' as const;
    }));
    const outcome: RelayOutcome = settled._tag === 'Success' ? settled.success : 'unconfirmed';
    reportFailure(stage, 'operation-failed', written.failure, outcome);
    if (settled._tag === 'Failure') reportFailure(stage, 'operation-failed', settled.failure, outcome);
    if (outcome === 'unconfirmed') return 'unconfirmed';
    return outcome === 'delivered' ? { ok: true } : { ok: false, error: 'failed' };
  });

  const settleDenial = Effect.fn('auth.oauth-callback.settle-denial')(function* (
    error: 'cancelled' | 'failed',
  ): Effect.fn.Return<CallbackOutcome> {
    const callbackResult = { ok: false as const, error };
    if (state.mode === 'external' || state.mode === 'dpop') {
      const relayStage = `${state.mode}-relay` as const;
      const completed = yield* Effect.result(completeFailedAttempt(state, callbackResult.error));
      if (completed._tag === 'Failure') {
        reportFailure(relayStage, 'operation-failed', completed.failure);
        callbackResult.error = 'failed';
      } else if (!completed.success) {
        callbackResult.error = 'failed';
        yield* reportUnavailable(state);
      }
    }
    return { result: callbackResult };
  });

  let stage: CallbackFailureStage = 'discord-exchange';
  const settleSuccess = Effect.fn('auth.oauth-callback.settle-success')(function* (
    code: string,
  ): Effect.fn.Return<CallbackOutcome, unknown> {
    const identity = yield* exchangeDiscordCode(config, { code, verifier: state.verifier });
    if (state.mode === 'dpop') {
      stage = 'dpop-config';
      const subject = dependencies.resolveDpopSubject(identity.id);
      stage = 'dpop-grant';
      const grant = yield* mintDpopConsumerGrant(state.attempt, subject, config);
      credentials.push(grant);
      const completion = { ok: true as const, grant };
      const { attempt } = state;
      return {
        result: yield* relaySuccess('dpop-relay', {
          attempt: state,
          complete: portStep(() => completeDpopConsumerAttempt(
            attempt, completion, dependencies.createDpopAttemptRepository(),
          )),
          fail: completeFailedAttempt(state, 'failed'),
          holds: openRepository(dependencies.createDpopAttemptRepository).pipe(
            Effect.flatMap((repository) => holdsDpopConsumerCompletion(attempt, completion, repository)),
          ),
        }),
      };
    }
    stage = 'session-token';
    const created = yield* portStep(() => createDiscordSessionToken(identity, config, state.legalVersion));
    credentials.push(created.token);
    if (state.mode === 'external') {
      const completion = { ok: true as const, sessionToken: created.token };
      const { attemptId } = state;
      // The first-party Cookie is issued whatever the relay outcome.
      return {
        result: yield* relaySuccess('external-relay', {
          attempt: state,
          complete: portStep(() => completeExternalEmbedAuthAttempt(
            attemptId, completion, dependencies.createExternalEmbedAttemptRepository(),
          )),
          fail: completeFailedAttempt(state, 'failed'),
          holds: openRepository(dependencies.createExternalEmbedAttemptRepository).pipe(
            Effect.flatMap((repository) => holdsExternalEmbedAuthCompletion(attemptId, completion, repository)),
          ),
        }),
        sessionToken: created.token,
      };
    }
    stage = 'embed-grant';
    const grant = state.surface === 'embed'
      ? yield* createEmbedGrant(created.token, dependencies.createEmbedGrantRepository())
      : undefined;
    return { result: { ok: true, grant }, sessionToken: created.token };
  });

  const settleFailure = Effect.fn('auth.oauth-callback.settle-failure')(function* (
    error: unknown,
  ): Effect.fn.Return<CallbackOutcome> {
    reportFailure(stage, 'operation-failed', error);
    if (state.mode === 'external' || state.mode === 'dpop') {
      const relayStage = `${state.mode}-relay` as const;
      yield* completeFailedAttempt(state, 'failed').pipe(
        Effect.catch((relayError) => Effect.sync(() => {
          reportFailure(relayStage, 'operation-failed', relayError);
        })),
      );
    }
    return { result: { ok: false, error: 'failed' } };
  });

  const outcome = query.kind !== 'success'
    ? yield* settleDenial(query.kind === 'error' && query.error === 'access_denied' ? 'cancelled' : 'failed')
    : yield* settleSuccess(query.code).pipe(
      // Every stage's failure, including a configuration fault that throws, is reported with its
      // stage and answered as a failed login.
      Effect.catchDefect(Effect.fail),
      Effect.catch(settleFailure),
    );
  return yield* Effect.try({
    try: () => respond(outcome.result, outcome.sessionToken),
    catch: (error) => error,
  }).pipe(Effect.catch((error) => Effect.sync(() => {
    // The relay already holds its result; only the page failed.
    reportFailure('callback-response', 'operation-failed', error);
    return respond({ ok: false, error: 'failed' });
  })));
});
