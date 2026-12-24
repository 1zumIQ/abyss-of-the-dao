import * as Effect from 'effect/Effect';

import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  buildAuthAttemptStartUrl,
  encodeBoundDpopAttempt,
  normalizeAuthReturnTo,
  normalizeWorkshopAuthReturnTo,
  readAuthAttemptStartUrl,
  sameBoundDpopAttempt,
  type AuthAttemptStart,
  type BoundDpopAttempt,
  type ConsumerPolicyId,
  type ResolvedAuthResultMessage,
} from '@daoyuan/auth/contracts';
import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { fork, type EffectRunner } from '@daoyuan/effect-kit/run';

import type { BrowserAuthState } from './auth-state';
import { AuthFlowCoordinator, type AuthFlowControlReason, type AuthFlowHandle } from './coordinator';
import type { DpopGrants } from './dpop-grants';
import { decodeDpopGrantMetadata } from './dpop-persistence';
import { presentAuthFailure, presentUserCancelled } from './failure-presenter';
import { isAbortError, unexpectedFailure } from './failures';
import type { AuthMessageKey } from './messages';
import { acceptsDpopConsumer, isEmbeddedAuthSurface, selectAuthNavigation } from './policy';
import type {
  AuthDpopPersistentCredential,
  AuthHttpResult,
  BrowserAuthPorts,
  ExternalAuthBridge,
  StorageAccessResult,
} from './ports';
import { sessionFailure, type BrowserAuthSession, type SessionLoadOutcome } from './session';
import { AUTH_PREFLIGHT_TIMEOUT_MS, CLIENT_CLOCK_SKEW_TOLERANCE_MS, waitFor } from './timing';
import type {
  AuthAdapterFailure,
  AuthenticatedSession,
  AuthFlowPhase,
  AuthNavigation,
  AuthSurface,
  BrowserAuthLoginIntent,
  BrowserAuthLoginResult,
  BrowserAuthSnapshot,
} from './types';

/** How long the user may take for one step: a permission prompt, a continuation click or Discord itself. */
const USER_STEP_TIMEOUT_MS = 5 * 60 * 1_000;
const RESULT_POLL_INITIAL_DELAY_MS = 500;
const RESULT_POLL_MAX_DELAY_MS = 2_000;
const ATTEMPT_MAX_TTL_MS = 6 * 60 * 1_000;

/** How a bound attempt's flow ends when the attempt expires before its result arrives. */
const ATTEMPT_RESULT_EXPIRED = Object.freeze({
  kind: 'retryable', stage: 'result-poll', reason: 'deadline-exceeded',
} as const) satisfies AuthAdapterFailure;
const CAPABILITY_PROBE_EXPIRED = Object.freeze({
  kind: 'retryable', stage: 'capability-probe', reason: 'deadline-exceeded',
} as const) satisfies AuthAdapterFailure;
const SESSION_CONFIRMATION_EXPIRED = Object.freeze({
  kind: 'retryable', stage: 'session-confirmation', reason: 'deadline-exceeded',
} as const) satisfies AuthAdapterFailure;

const NO_STORAGE_ACCESS: StorageAccessResult = Object.freeze({ attempted: false, granted: false });

export type BrowserAuthLoginOptions = Readonly<{
  returnTo?: string;
  /** Allows the registered consumer when an embedded Cookie cannot return. */
  consumerPolicyId?: ConsumerPolicyId;
  /**
   * The document holds work a navigation would lose, so a top-level page signs
   * in through a new tab instead of leaving. An embedded page always does.
   */
  preserveDocument?: boolean;
}>;

type LoginRequest = Readonly<{
  intent: BrowserAuthLoginIntent;
  navigation: AuthNavigation;
  returnTo: string;
  bridge: ExternalAuthBridge | null;
}>;
type LoginAttempt = LoginRequest & Readonly<{ flow: AuthFlowHandle<BrowserAuthLoginResult> }>;

/**
 * The wait before a bound attempt's next poll: a random share of the backoff
 * between half and all of it, never under the first delay. Embeds that saw the
 * same outage therefore spread their polls instead of retrying in lockstep,
 * within the unchanged first and maximum delays.
 */
function jitteredPollDelay(backoffMs: number): number {
  return Math.max(
    RESULT_POLL_INITIAL_DELAY_MS,
    Math.round(backoffMs / 2 + Math.random() * (backoffMs / 2)),
  );
}

function validFutureDeadline(value: string, now: number): number | null {
  const deadline = Date.parse(value);
  return Number.isFinite(deadline)
    && deadline > now
    && deadline <= now + ATTEMPT_MAX_TTL_MS + CLIENT_CLOCK_SKEW_TOLERANCE_MS
    ? Math.min(deadline, now + ATTEMPT_MAX_TTL_MS)
    : null;
}

function startsAttempt(href: string, origin: string, expected: AuthAttemptStart): boolean {
  const start = readAuthAttemptStartUrl(href, origin);
  return start !== null
    && buildAuthAttemptStartUrl(origin, start) === buildAuthAttemptStartUrl(origin, expected);
}

/**
 * One Discord sign-in at a time. A page that may be replaced leaves through
 * the first-party redirect. Any other page stays: it opens a one-time bound
 * attempt in a browser tab or through its host, polls for the result, and
 * confirms the session it can then read.
 */
export class BrowserAuthLogin {
  readonly #ports: BrowserAuthPorts;
  readonly #runner: EffectRunner;
  readonly #state: BrowserAuthState;
  readonly #grants: DpopGrants;
  readonly #session: BrowserAuthSession;
  readonly #listeners = new Set<(result: BrowserAuthLoginResult) => void>();
  readonly #coordinator: AuthFlowCoordinator<BrowserAuthLoginResult>;
  #attempt: LoginAttempt | undefined;
  /** Resumes the attempt that waits for a click; present only while one waits. */
  #resume: (() => void) | undefined;
  /** The active attempt was prepared, and no sign-in click has opened its link yet. */
  #preparing = false;

  constructor(options: Readonly<{
    ports: BrowserAuthPorts;
    runner: EffectRunner;
    state: BrowserAuthState;
    grants: DpopGrants;
    session: BrowserAuthSession;
  }>) {
    this.#ports = options.ports;
    this.#runner = options.runner;
    this.#state = options.state;
    this.#grants = options.grants;
    this.#session = options.session;
    this.#coordinator = new AuthFlowCoordinator({
      clock: this.#ports.clock,
      runner: this.#runner,
      onState: (generation, phase) => this.#state.publish({ flow: { generation, phase } }),
      onTerminal: (_generation, terminal) => {
        const attempt = this.#attempt;
        const prepared = this.#preparing;
        this.#attempt = undefined;
        this.#resume = undefined;
        this.#preparing = false;
        if (!attempt || terminal.kind === 'cancelled') return;
        if (prepared && terminal.kind === 'failed') {
          // Nobody asked for this sign-in yet. The click starts over and shows what fails then.
          this.#state.notifyFailure(terminal.failure);
          return;
        }
        this.#emitResult(terminal.kind === 'completed' ? terminal.value : {
          kind: 'failure',
          intent: attempt.intent,
          failure: terminal.failure,
          presentation: presentAuthFailure(terminal.failure, attempt),
        });
      },
    });
  }

  /** How the sign-in that the user started reaches Discord; undefined without one. */
  get navigation(): AuthNavigation | undefined {
    return this.#preparing ? undefined : this.#attempt?.navigation;
  }

  subscribeResults(listener: (result: BrowserAuthLoginResult) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  cancel(reason: AuthFlowControlReason): void {
    this.#coordinator.cancel(reason);
  }

  /** Continues the attempt that waits for a click, inside that click. */
  continue(): void {
    this.#resume?.();
  }

  /**
   * Prepares the bound link once the user has accepted the terms, so that the
   * sign-in click itself can open it. Only a page that opens a tab gains from
   * it, and only when it needs no click before that: a frame without Storage
   * Access must ask for it, and one that does not know its session must read it.
   */
  prepare(surface: AuthSurface, intent: BrowserAuthLoginIntent, options: BrowserAuthLoginOptions = {}): void {
    const { request, returnTo } = this.#describe(surface, intent, options);
    if (
      request.navigation !== 'new-tab'
      || !returnTo
      || this.#mayHaveUnreadSession(NO_STORAGE_ACCESS)
    ) return;
    const attempt = this.#begin(request, 'preparing');
    this.#preparing = true;
    this.#run(attempt, Effect.gen({ self: this }, function* () {
      this.#setDeadline(attempt.flow, AUTH_PREFLIGHT_TIMEOUT_MS, CAPABILITY_PROBE_EXPIRED);
      const embedded = isEmbeddedAuthSurface(surface);
      const granted = embedded && (yield* portStep(() => this.#ports.storageAccess.query()));
      if (!attempt.flow.isActive()) return;
      if (embedded && !granted) {
        this.cancel('dismissed');
        return;
      }
      yield* this.#authorize(
        attempt,
        undefined,
        { attempted: false, granted },
        this.#storageAccessRequest(surface, attempt),
      );
    }));
  }

  start(surface: AuthSurface, intent: BrowserAuthLoginIntent, options: BrowserAuthLoginOptions = {}): void {
    const { request, returnTo } = this.#describe(surface, intent, options);
    if (this.#openPrepared(request)) return;
    const attempt = this.#begin(request, 'probing');
    if (!returnTo) {
      attempt.flow.fail({ kind: 'terminal', stage: 'navigation', reason: 'invalid-request' });
      return;
    }
    if (attempt.navigation === 'redirect') {
      this.#redirect(attempt);
      return;
    }
    const consumerPolicyId = options.consumerPolicyId !== undefined
      && acceptsDpopConsumer(surface, options.consumerPolicyId)
      && this.#ports.dpop.isSupported()
      ? options.consumerPolicyId
      : undefined;
    this.#run(attempt, this.#runBound(attempt, consumerPolicyId, this.#storageAccessRequest(surface, attempt)));
  }

  /** What a sign-in asks for; `returnTo` is null when the surface refuses the requested one. */
  #describe(surface: AuthSurface, intent: BrowserAuthLoginIntent, options: BrowserAuthLoginOptions) {
    const bridge = isEmbeddedAuthSurface(surface) ? this.#ports.externalBrowser.currentCapability() : null;
    const requested = options.returnTo ?? this.#ports.navigation.currentReturnTo();
    const returnTo = surface === 'wiki-top-level' || surface === 'wiki-iframe'
      ? normalizeAuthReturnTo(requested)
      : normalizeWorkshopAuthReturnTo(requested);
    const request: LoginRequest = {
      intent,
      navigation: selectAuthNavigation({
        surface,
        externalBrowser: bridge !== null,
        preserveDocument: options.preserveDocument ?? false,
      }),
      returnTo: returnTo ?? requested,
      bridge,
    };
    return { request, returnTo };
  }

  /**
   * Asks for Storage Access on the click that calls it. A host's browser
   * shares no Cookies with the frame, and a top-level page already reads its own.
   */
  #storageAccessRequest(surface: AuthSurface, { bridge }: LoginAttempt): () => Promise<StorageAccessResult> {
    return () => (isEmbeddedAuthSurface(surface) && !bridge
      ? this.#ports.storageAccess.request()
      : Promise.resolve(NO_STORAGE_ACCESS));
  }

  #run({ flow }: LoginAttempt, steps: Effect.Effect<void, unknown>): void {
    fork(steps.pipe(
      failWithRecordedDefects,
      Effect.catch((error) => Effect.sync(() => {
        if (!flow.isActive() || isAbortError(error)) return;
        flow.fail(unexpectedFailure('result-poll', error));
      })),
    ));
  }

  /**
   * Opens the link prepared for this request inside the click that asks for
   * it. A link that is not ready yet is left behind: the click then starts the
   * whole sign-in, with its own chance to ask for Storage Access.
   */
  #openPrepared(request: LoginRequest): boolean {
    const attempt = this.#attempt;
    if (
      !this.#preparing
      || !this.#resume
      || attempt?.intent !== request.intent
      || attempt.navigation !== request.navigation
      || attempt.returnTo !== request.returnTo
    ) return false;
    this.#preparing = false;
    this.#resume();
    return true;
  }

  /** Confirms the session of a redirect that returned to this new document. */
  restore(result: ResolvedAuthResultMessage): void {
    const attempt = this.#begin({
      intent: result.surface === 'settings' ? 'settings' : 'prompt',
      navigation: 'redirect',
      returnTo: this.#ports.navigation.currentReturnTo(),
      bridge: null,
    }, 'verifying-session');
    const { flow } = attempt;
    if (!result.ok) {
      this.#settleRefused(attempt, result.error);
      return;
    }
    this.#setDeadline(flow, AUTH_PREFLIGHT_TIMEOUT_MS, SESSION_CONFIRMATION_EXPIRED);
    fork(portStep(() => this.#session.reload({ signal: flow.signal })).pipe(
      failWithRecordedDefects,
      Effect.catch((error) => Effect.succeed<SessionLoadOutcome>({
        kind: 'failure', failure: unexpectedFailure('session-confirmation', error),
      })),
      Effect.map((outcome) => {
        if (!flow.isActive()) return;
        if (outcome.kind === 'authenticated') this.#completeSignedIn(attempt, outcome.session);
        else flow.fail(sessionFailure(outcome));
      }),
    ));
  }

  #begin(
    request: LoginRequest,
    phase: Exclude<AuthFlowPhase, 'idle' | 'failed' | 'cancelled'>,
  ): LoginAttempt {
    this.#session.abortLogout('Login replaced logout');
    const flow = this.#coordinator.begin(phase);
    this.#attempt = { ...request, flow };
    return this.#attempt;
  }

  #setDeadline(
    flow: AuthFlowHandle<BrowserAuthLoginResult>,
    timeoutMs: number,
    failure: AuthAdapterFailure,
  ): void {
    flow.setDeadline(this.#ports.clock.now() + timeoutMs, failure);
  }

  #redirect({ flow, intent, returnTo }: LoginAttempt): void {
    this.#ports.navigation.storePendingRedirect({ surface: intent, returnTo });
    if (!this.#ports.navigation.submitLoginForm({
      surface: intent,
      mode: 'redirect',
      returnTo,
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    })) {
      flow.fail({ kind: 'terminal', stage: 'navigation', reason: 'navigation-unavailable' });
      return;
    }
    flow.complete({ kind: 'redirected', intent }, 'cancelled');
  }

  /**
   * Whether a session may exist that this page has not read: it has no answer
   * from the server yet, or its click just opened the primary Cookie to it. A
   * page that shows a session and still signs in asks to replace that one.
   */
  #mayHaveUnreadSession(storage: StorageAccessResult): boolean {
    const { status } = this.#state.snapshot;
    if (status === 'authenticated') return false;
    return status !== 'unauthenticated' || (storage.attempted && storage.granted);
  }

  /**
   * Signs in while this document stays open. A session nobody has read yet is
   * read first: one that exists needs no Discord round trip, and an unreadable
   * server never starts one.
   */
  readonly #runBound = Effect.fn('auth.browser.login')({ self: this }, function* (
    this: BrowserAuthLogin,
    attempt: LoginAttempt,
    consumerPolicyId: ConsumerPolicyId | undefined,
    requestStorageAccess: () => Promise<StorageAccessResult>,
  ): Effect.fn.Return<void, unknown> {
    const { flow } = attempt;
    this.#setDeadline(flow, USER_STEP_TIMEOUT_MS, {
      kind: 'retryable', stage: 'navigation', reason: 'deadline-exceeded',
    });
    const storage = yield* portStep(requestStorageAccess);
    if (!flow.isActive()) return;

    this.#setDeadline(flow, AUTH_PREFLIGHT_TIMEOUT_MS, SESSION_CONFIRMATION_EXPIRED);
    if (this.#mayHaveUnreadSession(storage)) {
      const existing = yield* this.#readSession(attempt, storage);
      if (!flow.isActive()) return;
      if (existing.kind === 'authenticated') {
        flow.complete({ kind: 'authenticated', intent: attempt.intent, session: existing.session });
        return;
      }
      if (existing.kind !== 'unauthenticated') {
        flow.fail(sessionFailure(existing));
        return;
      }
    }

    yield* this.#authorize(attempt, consumerPolicyId, storage, requestStorageAccess);
  });

  /** Chooses the credential this document can hold, and authorizes it through Discord. */
  readonly #authorize = Effect.fn('auth.browser.authorize')({ self: this }, function* (
    this: BrowserAuthLogin,
    attempt: LoginAttempt,
    consumerPolicyId: ConsumerPolicyId | undefined,
    storage: StorageAccessResult,
    requestStorageAccess: () => Promise<StorageAccessResult>,
  ): Effect.fn.Return<void, unknown> {
    const { flow } = attempt;
    // Granted access reads the primary Cookie, whatever a partitioned one can do.
    if (!storage.granted) {
      this.#setDeadline(flow, AUTH_PREFLIGHT_TIMEOUT_MS, CAPABILITY_PROBE_EXPIRED);
      const probe = yield* portStep(() => this.#ports.http.probeEmbedCookie(flow.signal));
      if (!flow.isActive()) return;
      if (probe.kind === 'failure') {
        const unavailable = probe.failure.kind === 'capability-unavailable';
        if (unavailable && consumerPolicyId) {
          yield* this.#authorizeConsumer(attempt, consumerPolicyId);
          return;
        }
        // A browser that refused Storage Access may grant it once the user has
        // visited the first-party page, which this attempt opens.
        if (!unavailable || !storage.attempted) {
          flow.fail(probe.failure);
          return;
        }
      }
    }
    yield* this.#authorizeSession(attempt, storage, requestStorageAccess);
  });

  /** The session this document reads, through the primary Cookie when Storage Access opened it. */
  #readSession({ flow }: LoginAttempt, storage: StorageAccessResult): Effect.Effect<SessionLoadOutcome, unknown> {
    return portStep(() => (storage.granted
      ? this.#session.adoptPrimary(flow.signal)
      : this.#session.reload({ signal: flow.signal, requireFreshResponse: true })));
  }

  readonly #authorizeSession = Effect.fn('auth.browser.authorize-session')({ self: this }, function* (
    this: BrowserAuthLogin,
    attempt: LoginAttempt,
    storage: StorageAccessResult,
    requestStorageAccess: () => Promise<StorageAccessResult>,
  ): Effect.fn.Return<void, unknown> {
    const { flow, returnTo } = attempt;
    const createdResult = yield* portStep(() => this.#ports.http.createExternalAttempt(
      returnTo,
      DAOYUAN_WIKI_LEGAL_VERSION,
      flow.signal,
    ));
    if (!flow.isActive()) return;
    if (createdResult.kind === 'failure') {
      flow.fail(createdResult.failure);
      return;
    }
    const created = createdResult.value;
    const settled = yield* this.#awaitBoundAttempt(attempt, {
      created,
      accepted: startsAttempt(created.startUrl, this.#ports.navigation.currentOrigin(), {
        surface: 'embed', mode: 'external', returnTo, attemptId: created.attemptId,
      }),
      refusal: 'unauthorized',
      readyKey: storage.attempted && !storage.granted ? 'embeddedStorageNotGranted' : 'ready',
      waitingKey: attempt.bridge ? 'systemBrowserRequested' : 'completeAuthorization',
      poll: () => this.#ports.http.pollExternalAttempt(created.attemptId, created.pollSecret, flow.signal),
    });
    if (settled?.status === 'succeeded') yield* this.#confirmSession(attempt, storage, requestStorageAccess);
  });

  /**
   * Confirms the session a consumed result established. The result is gone, so
   * nothing here polls or authorizes again. When this document still cannot
   * read the session, or the server did not answer, the attempt stays open for
   * a click, which can ask for the Storage Access that the first-party visit
   * made available.
   */
  readonly #confirmSession = Effect.fn('auth.browser.confirm-session')({ self: this }, function* (
    this: BrowserAuthLogin,
    attempt: LoginAttempt,
    initialStorage: StorageAccessResult,
    requestStorageAccess: () => Promise<StorageAccessResult>,
  ): Effect.fn.Return<void, unknown> {
    const { flow } = attempt;
    let storage = initialStorage;
    for (;;) {
      flow.transition('verifying-session');
      this.#setDeadline(flow, AUTH_PREFLIGHT_TIMEOUT_MS, SESSION_CONFIRMATION_EXPIRED);
      const outcome = yield* this.#readSession(attempt, storage);
      if (!flow.isActive()) return;
      if (outcome.kind === 'authenticated') {
        this.#completeSignedIn(attempt, outcome.session);
        return;
      }
      const failure = sessionFailure(outcome);
      const awaitsAccess = outcome.kind === 'unauthenticated' && storage.attempted && !storage.granted;
      if (!awaitsAccess && failure.kind !== 'retryable') {
        flow.fail(failure);
        return;
      }
      // The attempt stays open, so its cause is reported now.
      this.#state.notifyFailure(failure);
      this.#setDeadline(flow, USER_STEP_TIMEOUT_MS, SESSION_CONFIRMATION_EXPIRED);
      const requested = yield* this.#awaitClick(attempt, {
        continuation: 'confirm-session',
        noticeKey: awaitsAccess ? 'sessionNotReceived' : presentAuthFailure(failure, attempt).messageKey,
        phase: 'verifying-session',
      }, requestStorageAccess);
      if (!requested) return;
      storage = yield* awaitPort(requested);
      if (!flow.isActive()) return;
    }
  });

  readonly #authorizeConsumer = Effect.fn('auth.browser.authorize-consumer')({ self: this }, function* (
    this: BrowserAuthLogin,
    attempt: LoginAttempt,
    consumerPolicyId: ConsumerPolicyId,
  ): Effect.fn.Return<void, unknown> {
    const { flow } = attempt;
    flow.transition('establishing-session');
    const baseline = yield* portStep(() => this.#grants.refresh());
    if (!flow.isActive()) return;
    if ('kind' in baseline) {
      flow.fail(baseline);
      return;
    }
    const keyResult = yield* portStep(() => this.#ports.dpop.createKey());
    if (!flow.isActive()) return;
    if (keyResult.kind === 'failure') {
      flow.fail(keyResult.failure);
      return;
    }

    const binding = {
      attemptId: this.#ports.navigation.createAttemptId(),
      consumerPolicyId,
      jkt: keyResult.value.jkt,
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    } satisfies BoundDpopAttempt;
    const boundAttempt = encodeBoundDpopAttempt(binding);
    const createdResult = yield* portStep(() => this.#ports.http.createDpopAttempt(boundAttempt, flow.signal));
    if (!flow.isActive()) return;
    if (createdResult.kind === 'failure') {
      flow.fail(createdResult.failure);
      return;
    }
    const created = createdResult.value;
    const settled = yield* this.#awaitBoundAttempt(attempt, {
      created,
      accepted: sameBoundDpopAttempt(created.attempt.data, binding)
        && startsAttempt(created.startUrl, this.#ports.navigation.currentOrigin(), {
          mode: 'dpop', attemptId: binding.attemptId,
        }),
      refusal: 'invalid-credential',
      readyKey: 'ready',
      waitingKey: 'completeAuthorization',
      poll: () => this.#ports.http.pollDpopAttempt(boundAttempt, created.pollSecret, flow.signal),
    });
    if (settled?.status !== 'succeeded') return;

    const metadata = decodeDpopGrantMetadata(settled.grant);
    const nowSeconds = Math.floor(this.#ports.clock.now() / 1_000);
    if (
      metadata === null
      || metadata.issuedAt > nowSeconds + CLIENT_CLOCK_SKEW_TOLERANCE_MS / 1_000
      || metadata.expiresAt <= nowSeconds
      || metadata.jkt !== binding.jkt
      || !metadata.consumerPolicyIds.includes(consumerPolicyId)
      || !sameBoundDpopAttempt(settled.attempt.data, binding)
    ) {
      flow.fail({ kind: 'terminal', stage: 'credential-establishment', reason: 'invalid-credential' });
      return;
    }
    const credential = Object.freeze({
      ...keyResult.value.key,
      grant: settled.grant,
    }) satisfies AuthDpopPersistentCredential;
    const notInstalled = yield* this.#grants.install(baseline, credential, flow.isActive);
    if (!flow.isActive()) return;
    if (notInstalled) {
      flow.fail(notInstalled);
      return;
    }
    const authorization = this.#grants.authorization(consumerPolicyId);
    if (!authorization) {
      flow.fail({ kind: 'terminal', stage: 'credential-storage', reason: 'invalid-credential' });
      return;
    }
    flow.complete({ kind: 'authorized', intent: attempt.intent, authorization });
  });

  /**
   * Opens a created attempt's start URL and polls the attempt until it
   * settles. Returns the poll that delivered a result; undefined means that
   * the flow has already ended, as a cancelled, failed or expired attempt ends it.
   */
  #awaitBoundAttempt<Result extends Readonly<{ status: string }>>(
    attempt: LoginAttempt,
    bound: Readonly<{
      created: Readonly<{ expiresAt: string; startUrl: string }>;
      /** Whether the response names the attempt this page asked for. */
      accepted: boolean;
      /** Why the flow fails when the response is not accepted or has no usable deadline. */
      refusal: 'unauthorized' | 'invalid-credential';
      /** What the page says while the prepared link waits for its click. */
      readyKey: AuthMessageKey;
      /** What the page says while Discord is open. */
      waitingKey: AuthMessageKey;
      poll(): Promise<AuthHttpResult<Result>>;
    }>,
  ): Effect.Effect<Result | undefined, unknown> {
    return Effect.gen({ self: this }, function* () {
      const { flow, bridge } = attempt;
      const { startUrl } = bound.created;
      const deadline = validFutureDeadline(bound.created.expiresAt, this.#ports.clock.now());
      if (deadline === null || !bound.accepted) {
        flow.fail({ kind: 'terminal', stage: 'attempt-create', reason: bound.refusal });
        return undefined;
      }
      // A prepared link that waits past half its life would leave Discord too
      // little of the rest, so it is dropped then and the click makes a new one.
      const now = this.#ports.clock.now();
      flow.setDeadline(this.#preparing ? now + (deadline - now) / 2 : deadline, ATTEMPT_RESULT_EXPIRED);
      // Only a click may open a tab, and the one that started this sign-in has
      // been spent on the requests since. The host needs none.
      const navigated = bridge
        ? this.#ports.externalBrowser.open(bridge, startUrl)
        : (yield* this.#awaitClick(attempt, {
            continuation: 'authorize',
            noticeKey: bound.readyKey,
            phase: 'authorizing',
          }, () => this.#ports.navigation.submitAuthAttempt(startUrl)));
      if (!flow.isActive()) return undefined;
      if (!navigated) {
        flow.fail({ kind: 'terminal', stage: 'navigation', reason: 'navigation-unavailable' });
        return undefined;
      }
      flow.setDeadline(deadline, ATTEMPT_RESULT_EXPIRED);
      if (bridge) this.#failWhenHostOpenFails(flow, bridge);
      this.#publishStep(flow, { phase: 'waiting-result', noticeKey: bound.waitingKey });

      let delayMs = RESULT_POLL_INITIAL_DELAY_MS;
      while (flow.isActive()) {
        yield* portStep(() => waitFor(jitteredPollDelay(delayMs), flow.signal, this.#runner));
        if (!flow.isActive()) return undefined;
        const polled = yield* portStep(() => bound.poll());
        if (!flow.isActive()) return undefined;
        if (polled.kind === 'failure' || polled.value.status === 'pending') {
          if (!this.#continueResultPoll(flow, deadline, polled)) return undefined;
          delayMs = Math.min(delayMs * 2, RESULT_POLL_MAX_DELAY_MS);
          continue;
        }
        const { status } = polled.value;
        if (status === 'cancelled' || status === 'failed') {
          this.#settleRefused(attempt, status);
          return undefined;
        }
        return polled.value;
      }
      return undefined;
    });
  }

  /**
   * Whether a bound attempt's poll loop goes on after a pending result or a
   * failed poll. The result route reads the attempt before it consumes a
   * completed result, so a retryable failure (Auth unavailable, a lost
   * response) leaves the attempt as it was for the next poll. Only a
   * completion whose consuming response was lost is gone, and the next poll
   * then ends the flow as unauthorized. Retryable failures therefore keep
   * polling until the attempt deadline, which reports the latest failure
   * while one is outstanding rather than a bare expiry. Terminal failures end
   * the flow at once.
   */
  #continueResultPoll(
    flow: AuthFlowHandle<BrowserAuthLoginResult>,
    deadline: number,
    polled: AuthHttpResult<unknown>,
  ): boolean {
    if (polled.kind === 'failure' && polled.failure.kind !== 'retryable') {
      flow.fail(polled.failure);
      return false;
    }
    flow.setDeadline(deadline, polled.kind === 'failure' ? polled.failure : ATTEMPT_RESULT_EXPIRED);
    return true;
  }

  /**
   * Ends a system-browser attempt at once when the host reports that its
   * opener failed, instead of waiting for the attempt deadline.
   */
  #failWhenHostOpenFails(
    flow: AuthFlowHandle<BrowserAuthLoginResult>,
    bridge: ExternalAuthBridge,
  ): void {
    const stop = this.#ports.externalBrowser.subscribeOpenFailure(bridge, () => {
      flow.fail({ kind: 'terminal', stage: 'navigation', reason: 'navigation-unavailable' });
    });
    if (flow.signal.aborted) stop();
    else flow.signal.addEventListener('abort', stop, { once: true });
  }

  /**
   * Waits for the user's click and runs `act` inside it, before any
   * asynchronous step can lose the activation that opening a tab or asking for
   * Storage Access needs. Undefined means that the flow ended first.
   */
  #awaitClick<Result>(
    { flow }: LoginAttempt,
    step: Readonly<{
      continuation: NonNullable<BrowserAuthSnapshot['flow']['continuation']>;
      noticeKey: AuthMessageKey;
      phase: 'authorizing' | 'verifying-session';
    }>,
    act: () => Result,
  ): Effect.Effect<Result | undefined> {
    return Effect.callback<Result | undefined>((resume) => {
      const cancelled = () => resume(Effect.succeed(undefined));
      flow.signal.addEventListener('abort', cancelled, { once: true });
      this.#resume = () => {
        this.#resume = undefined;
        flow.signal.removeEventListener('abort', cancelled);
        flow.transition(step.phase);
        // An action that throws is a bug, which fails the flow with it.
        resume(this.#runner.runSync(Effect.exit(Effect.sync(act))));
      };
      if (!this.#preparing) this.#publishStep(flow, step);
    });
  }

  #publishStep(
    { generation }: AuthFlowHandle<BrowserAuthLoginResult>,
    step: Omit<BrowserAuthSnapshot['flow'], 'generation'>,
  ): void {
    this.#state.publish({ flow: { generation, ...step } });
  }

  #completeSignedIn({ flow, intent }: LoginAttempt, session: AuthenticatedSession): void {
    this.#ports.sessionBroadcast.broadcast();
    flow.complete({ kind: 'authenticated', intent, session });
  }

  /** Ends the flow as Discord's page did: by the user's own cancellation, or by a failed callback. */
  #settleRefused({ flow, intent }: LoginAttempt, refusal: 'cancelled' | 'failed'): void {
    if (refusal === 'failed') {
      flow.fail({ kind: 'terminal', stage: 'oauth-callback', reason: 'invalid-credential' });
      return;
    }
    flow.complete({
      kind: 'user-cancelled',
      intent,
      presentation: presentUserCancelled(),
    }, 'cancelled');
  }

  #emitResult(result: BrowserAuthLoginResult): void {
    if (result.kind === 'failure') this.#state.notifyFailure(result.failure);
    for (const listener of this.#listeners) listener(result);
  }
}
