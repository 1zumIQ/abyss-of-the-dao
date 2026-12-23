import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as FiberHandle from 'effect/FiberHandle';
import * as Scope from 'effect/Scope';

import { reportDefect } from '@daoyuan/effect-kit/defect';
import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { readFailureKind } from '@daoyuan/effect-kit/failure-run';
import { fork, liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

import type { AuthMessageKey } from './messages';
import {
  AUTH_POPUP_MESSAGE_TYPE,
  DAOYUAN_WIKI_LEGAL_VERSION,
  DPOP_ACCESS_TOKEN_TTL_SECONDS,
  DPOP_TOKEN_EXCHANGE_ERROR_STATUS,
  buildAuthAttemptStartUrl,
  decodeAuthResultMessage,
  encodeDpopTokenExchangeError,
  encodeBoundDpopAttempt,
  isDpopConsumerRequest,
  normalizeAuthReturnTo,
  normalizeWorkshopAuthReturnTo,
  readAuthAttemptStartUrl,
  resolveAuthResultSurface,
  sameBoundDpopAttempt,
  type AuthAttemptStart,
  type AuthSessionResponse,
  type AuthSessionUnauthenticatedReason,
  type BoundDpopAttempt,
  type BoundDpopAttemptEnvelope,
  type ConsumerPolicyId,
  type AuthSurface as ProtocolAuthSurface,
  type ResolvedAuthResultMessage,
} from '@daoyuan/auth/contracts';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { untilAborted } from '@daoyuan/effect-kit/dom';
import { AuthFlowCoordinator, type AuthFlowHandle } from './coordinator';
import { createDefaultBrowserAuthPorts } from './default-adapters';
import {
  decodeDpopGrantMetadata,
  type DpopGrantMetadata,
} from './dpop-persistence';
import { presentAuthFailure, presentUserCancelled } from './failure-presenter';
import { isEmbeddedAuthSurface, selectCookieAuthPlan, selectDpopAuthPlan } from './policy';
import type {
  AuthDpopPersistentCredential,
  AuthDpopPersistentState,
  AuthDpopKeyHandle,
  AuthDpopStorageFailure,
  AuthHttpResult,
  AuthPopupHandle,
  BrowserAuthPorts,
  ExternalAuthBridge,
  StorageAccessResult,
} from './ports';
import type {
  AuthAdapterFailure,
  AuthFailureStage,
  AuthKnownSession,
  AuthFlowPhase,
  AuthPlan,
  AuthSurface,
  AuthenticatedSession,
  BrowserAuthConsumerResult,
  BrowserConsumerAuthorization,
  BrowserAuthLoginIntent,
  BrowserAuthLoginResult,
  BrowserAuthLogoutResult,
  BrowserAuthSessionResult,
  BrowserAuthSnapshot,
} from './types';

const EMBED_AUTH_RESULT_POLL_TIMEOUT_MS = 5 * 60 * 1_000;
const EMBED_AUTH_RESULT_CLOSE_GRACE_MS = 8 * 1_000;
const EMBED_AUTH_RESULT_POLL_INITIAL_DELAY_MS = 500;
const EMBED_AUTH_RESULT_POLL_MAX_DELAY_MS = 2_000;
/** How a bound attempt's flow ends when the attempt expires before its result arrives. */
const ATTEMPT_RESULT_EXPIRED = Object.freeze({
  kind: 'retryable',
  stage: 'result-poll',
  reason: 'deadline-exceeded',
} as const) satisfies AuthAdapterFailure;
const EXTERNAL_AUTH_ATTEMPT_MAX_TTL_MS = 6 * 60 * 1_000;
const DPOP_ACCESS_TOKEN_TTL_MS = DPOP_ACCESS_TOKEN_TTL_SECONDS * 1_000;
/**
 * A device clock may run behind the server's. A freshly issued server
 * timestamp may lie up to this much beyond its protocol lifetime on the
 * client clock; local timers still end within that lifetime after receipt.
 * A timestamp already past on the client clock stays rejected, and the
 * server remains authoritative for every credential.
 */
const CLIENT_CLOCK_SKEW_TOLERANCE_MS = 5 * 60 * 1_000;
const AUTH_PREFLIGHT_TIMEOUT_MS = 10 * 1_000;

type SessionLoadOutcome =
  | Readonly<{ kind: 'authenticated'; session: AuthenticatedSession }>
  | Readonly<{ kind: 'unauthenticated'; reason: AuthSessionUnauthenticatedReason }>
  | Readonly<{ kind: 'failure'; failure: AuthAdapterFailure }>
  | Readonly<{ kind: 'superseded' }>;

type SessionLoadOptions = Readonly<{
  force?: boolean;
  signal?: AbortSignal;
  requireFreshResponse?: boolean;
}>;

type PrimarySessionAdoption = Readonly<{
  fallbackSynchronized: boolean;
  sessionReady: boolean;
  session?: AuthenticatedSession;
  failure?: AuthAdapterFailure;
}>;

type FlowMeta = Readonly<{
  intent: BrowserAuthLoginIntent;
  plan: AuthPlan;
  protocolSurface: ProtocolAuthSurface;
  returnTo: string;
  surface: AuthSurface;
}>;

type PopupAttempt = {
  kind: 'popup';
  flow: AuthFlowHandle<BrowserAuthLoginResult>;
  meta: FlowMeta;
  popup: AuthPopupHandle | null;
  requestId: string;
  navigationStarted: boolean;
  resultAccepted: boolean;
  storageAccess?: Promise<StorageAccessResult>;
};

type RelayAttempt = {
  kind: 'relay';
  flow: AuthFlowHandle<BrowserAuthLoginResult>;
  meta: FlowMeta;
  resultAccepted: boolean;
  authorize?: () => void;
};

type BrowserAttempt = PopupAttempt | RelayAttempt;

type ConsumerRequirement = Readonly<{
  controller: AbortController;
  generation: number;
}>;

type DpopAccessCredential = Readonly<{
  accessToken: string;
  expiresAt: number;
  generation: string;
  key: AuthDpopKeyHandle;
}>;

type DpopExchangeOutcome =
  | Readonly<{ kind: 'success'; credential: DpopAccessCredential }>
  | Readonly<{ kind: 'response'; response: Response }>;

export type BrowserAuthFacadeOptions = Readonly<{
  surface: AuthSurface;
  /** Passive startup may adopt primary storage only for the legacy Wiki flow. */
  adoptGrantedStorageAccessOnStart?: boolean;
  /** Optional same-origin fallback used only when the default session endpoint is absent. */
  sessionFallbackPath?: string;
  ports?: BrowserAuthPorts;
  /** Runs the facade's delays and deadlines; tests pass a runner with a virtual clock. */
  runner?: EffectRunner;
  /** Receives unexpected failures at their final browser owner, before safe response projection. */
  onFailure?(failure: AuthAdapterFailure): void;
}>;

export type BrowserAuthLoginOptions = Readonly<{
  returnTo?: string;
  /** Allows the registered consumer when an embedded Cookie cannot return. */
  consumerPolicyId?: ConsumerPolicyId;
}>;

export type BrowserAuthFacade = Readonly<{
  start(): void;
  stop(): void;
  setSurface(surface: AuthSurface): void;
  subscribe(listener: () => void): () => void;
  subscribeSessionChanges(
    listener: (session: AuthenticatedSession | undefined) => void,
  ): () => void;
  subscribeLoginResults(listener: (result: BrowserAuthLoginResult) => void): () => void;
  getSnapshot(): BrowserAuthSnapshot;
  loadSession(options?: Readonly<{ force?: boolean }>): Promise<BrowserAuthSessionResult>;
  requireSession(): Promise<BrowserAuthSessionResult>;
  requireConsumer(
    consumerPolicyId: ConsumerPolicyId,
  ): Promise<BrowserAuthConsumerResult>;
  startLogin(intent: BrowserAuthLoginIntent, options?: BrowserAuthLoginOptions): void;
  fetchConsumer(
    consumerPolicyId: ConsumerPolicyId,
    input: string | URL,
    init?: RequestInit,
  ): Promise<Response>;
  continueLogin(): void;
  cancelLogin(): void;
  openTopLevelWorkshop(returnTo: string): boolean;
  expireSession(): void;
  logout(): Promise<BrowserAuthLogoutResult>;
}>;

function cancellationReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error ? signal.reason : new DOMException('Auth attempt cancelled', 'AbortError');
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function unexpectedFailure(
  stage: AuthFailureStage,
  cause?: unknown,
): AuthAdapterFailure {
  return {
    kind: 'terminal',
    stage,
    reason: 'unexpected-http-status',
    status: 0,
    ...(cause === undefined ? {} : { diagnostics: { error: cause } }),
  };
}

/** What a credential store that could not answer means for auth; a bug in its code never reads as an unavailable store. */
function storageFailure({ cause }: Partial<AuthDpopStorageFailure> = {}): AuthAdapterFailure {
  if (readFailureKind(cause) === 'defect') return unexpectedFailure('credential-storage', cause);
  return {
    kind: 'terminal',
    stage: 'credential-storage',
    reason: 'storage-unavailable',
    ...(cause === undefined ? {} : { diagnostics: { error: cause } }),
  };
}

function sessionFailure(outcome: Exclude<SessionLoadOutcome, { kind: 'authenticated' }>) {
  switch (outcome.kind) {
    case 'failure':
      return outcome.failure;
    case 'superseded':
      return {
        kind: 'terminal',
        stage: 'session-confirmation',
        reason: 'session-superseded',
      } satisfies AuthAdapterFailure;
    case 'unauthenticated':
      return {
        kind: 'terminal',
        stage: 'session-confirmation',
        reason: outcome.reason === 'cookie-missing' ? 'cookie-missing' : 'session-invalid',
      } satisfies AuthAdapterFailure;
  }
}

function cookiePlanForRestoredResult(
  surface: ProtocolAuthSurface,
): AuthPlan {
  return {
    kind: 'cookie-session',
    navigation: 'redirect',
    session: surface === 'embed' ? 'embed-cookie' : 'primary-cookie',
  };
}

/**
 * The wait before a bound attempt's next poll: a random share of the backoff
 * between half and all of it, never under the first delay. Embeds that saw the
 * same outage therefore spread their polls instead of retrying in lockstep,
 * within the unchanged first and maximum delays.
 */
function jitteredPollDelay(backoffMs: number): number {
  return Math.max(
    EMBED_AUTH_RESULT_POLL_INITIAL_DELAY_MS,
    Math.round(backoffMs / 2 + Math.random() * (backoffMs / 2)),
  );
}

function validFutureDeadline(
  value: string,
  now: number,
  maxTtlMs = EXTERNAL_AUTH_ATTEMPT_MAX_TTL_MS,
): number | null {
  const deadline = Date.parse(value);
  return Number.isFinite(deadline)
    && deadline > now
    && deadline <= now + maxTtlMs + CLIENT_CLOCK_SKEW_TOLERANCE_MS
    ? Math.min(deadline, now + maxTtlMs)
    : null;
}

function startsAttempt(href: string, origin: string, expected: AuthAttemptStart): boolean {
  const start = readAuthAttemptStartUrl(href, origin);
  return start !== null
    && buildAuthAttemptStartUrl(origin, start) === buildAuthAttemptStartUrl(origin, expected);
}

class DefaultBrowserAuthFacade implements BrowserAuthFacade {
  readonly #ports: BrowserAuthPorts;
  readonly #adoptGrantedStorageAccessOnStart: boolean;
  #surface: AuthSurface;
  readonly #listeners = new Set<() => void>();
  readonly #sessionListeners = new Set<
    (session: AuthenticatedSession | undefined) => void
  >();
  readonly #onFailure: BrowserAuthFacadeOptions['onFailure'];
  /** Failures already given to the reporter: a login can end with one a session read reported. */
  readonly #notifiedFailures = new WeakSet<AuthAdapterFailure>();
  /** A broken reporter throws on every failure, so the facade reports it once. */
  #reporterDefectReported = false;
  readonly #loginResultListeners = new Set<(result: BrowserAuthLoginResult) => void>();
  readonly #flowMeta = new Map<number, FlowMeta>();
  readonly #coordinator: AuthFlowCoordinator<BrowserAuthLoginResult>;
  #snapshot: BrowserAuthSnapshot = {
    status: 'unknown',
    sessionRevision: 0,
    consumerAuthorizations: [],
    flow: { generation: 0, phase: 'idle' },
  };
  readonly #consumerCredentials = new Map<ConsumerPolicyId, DpopAccessCredential>();
  readonly #consumerExchangePromises = new Map<
    ConsumerPolicyId,
    Promise<DpopExchangeOutcome>
  >();
  #persistentDpopState: AuthDpopPersistentState | undefined;
  #persistentDpopMetadata: DpopGrantMetadata | undefined;
  #rejectedPersistentDpopGeneration: string | undefined;
  #persistentDpopRead: Promise<
    AuthDpopPersistentState | AuthAdapterFailure
  > | undefined;
  #session: AuthenticatedSession | undefined;
  #sessionRequestGeneration = 0;
  #loadPromise: Promise<SessionLoadOutcome> | undefined;
  #sessionLifetime = new AbortController();
  #ambientSessionController: AbortController | undefined;
  /**
   * The last session read failed transiently with no session known, as a
   * startup read can when the connection drops. The page reads again when it
   * returns visible; any committed read clears it.
   */
  #retrySessionWhenVisible = false;
  // Fresh reads can run alongside #loadPromise and own the visible status.
  #sessionLoadingOwner: object | undefined;
  #primarySessionAdoption: Promise<PrimarySessionAdoption> | undefined;
  #primarySessionAdoptionController: AbortController | undefined;
  #consumerRequirementGeneration = 0;
  #consumerRequirement: ConsumerRequirement | undefined;
  #attempt: BrowserAttempt | undefined;
  readonly #runner: EffectRunner;
  /** What one `start` holds until `stop`: the deferred restore of a redirect result. */
  #run: Readonly<{ scope: Scope.Closeable; restore: FiberHandle.FiberHandle }> | undefined;
  #started = false;
  #stopSubscriptions: Array<() => void> = [];
  #logoutController: AbortController | undefined;

  constructor(options: BrowserAuthFacadeOptions) {
    this.#onFailure = options.onFailure;
    this.#ports = options.ports ?? createDefaultBrowserAuthPorts({
      sessionFallbackPath: options.sessionFallbackPath,
      runner: options.runner,
    });
    this.#runner = options.runner ?? liveRunner;
    this.#adoptGrantedStorageAccessOnStart =
      options.adoptGrantedStorageAccessOnStart ?? true;
    this.#surface = options.surface;
    this.#coordinator = new AuthFlowCoordinator({
      clock: this.#ports.clock,
      runner: this.#runner,
      onState: (generation, phase) => {
        this.#setFlow({ generation, phase });
      },
      onTerminal: (generation, terminal) => {
        const meta = this.#flowMeta.get(generation);
        const attempt = this.#attempt?.flow.generation === generation
          ? this.#attempt
          : undefined;
        if (
          attempt?.kind === 'popup'
          && attempt.popup
          && terminal.kind === 'completed'
        ) {
          this.#ports.navigation.closePopup(attempt.popup);
        }
        if (attempt && terminal.kind === 'cancelled') {
          if (attempt.kind === 'popup' && attempt.popup) {
            this.#ports.navigation.closePopup(attempt.popup);
          }
        }
        if (attempt && terminal.kind === 'failed' && terminal.failure.reason === 'deadline-exceeded') {
          if (attempt.kind === 'popup' && attempt.popup) {
            this.#ports.navigation.closePopup(attempt.popup);
          }
        }
        if (attempt) this.#attempt = undefined;
        this.#flowMeta.delete(generation);
        this.#setFlow({ generation, phase: this.#snapshot.flow.phase });

        if (!meta || terminal.kind === 'cancelled') return;
        if (terminal.kind === 'completed') {
          this.#emitLoginResult(terminal.value);
          return;
        }
        const presentation = presentAuthFailure(terminal.failure, {
          surface: meta.surface,
          navigation: meta.plan.navigation,
          session: meta.plan.session,
        });
        this.#emitLoginResult({
          kind: 'failure',
          intent: meta.intent,
          failure: terminal.failure,
          presentation,
        });
      },
    });
  }

  start(): void {
    if (this.#started) return;
    if (this.#sessionLifetime.signal.aborted) this.#sessionLifetime = new AbortController();
    this.#started = true;
    this.#stopSubscriptions = [
      this.#ports.navigation.subscribeWindowMessages((message) => {
        const attempt = this.#attempt;
        if (
          !attempt
          || attempt.kind !== 'popup'
          || attempt.resultAccepted
          || !attempt.flow.isActive()
          || !attempt.navigationStarted
          || message.origin !== this.#ports.navigation.currentOrigin()
        ) return;
        const decoded = decodeAuthResultMessage(message.data);
        if (!decoded) return;
        const result = resolveAuthResultSurface(decoded, attempt.meta.protocolSurface);
        if (!result) return;
        if (result.requestId && result.requestId !== attempt.requestId) return;
        if (attempt.popup) {
          if (!this.#ports.navigation.isPopupSource(attempt.popup, message.source)) return;
        } else {
          if (
            result.requestId !== attempt.requestId
            || decoded.surface !== attempt.meta.protocolSurface
          ) return;
          const popup = this.#ports.navigation.popupSource(message.source);
          if (!popup) return;
          attempt.popup = popup;
        }
        this.#acceptAuthResult(attempt, result);
      }),
      this.#ports.navigation.subscribeResultChannel((message) => {
        const attempt = this.#attempt;
        if (
          !attempt
          || attempt.kind !== 'popup'
          || attempt.resultAccepted
          || !attempt.flow.isActive()
          || !attempt.navigationStarted
          || message.requestId !== attempt.requestId
        ) return;
        const result = resolveAuthResultSurface(
          message.message,
          attempt.meta.protocolSurface,
        );
        if (result && (!result.requestId || result.requestId === attempt.requestId)) {
          this.#acceptAuthResult(attempt, result);
        }
      }),
      this.#ports.sessionBroadcast.subscribe(() => {
        this.#reloadAmbientSession();
        void this.#refreshPersistentDpopState();
      }),
      this.#ports.externalBrowser.subscribeCapability(() => undefined),
      this.#ports.lifecycle.subscribeVisible(() => {
        if (this.#ports.lifecycle.isVisible()) {
          void this.#refreshPersistentDpopState();
        }
        if (
          this.#ports.lifecycle.isVisible()
          // Logout confirms the session itself; a read now would supersede it
          // and could commit the Cookie it is deleting.
          && !this.#logoutController
          && (
            (this.#isEmbeddedSurface() && this.#session)
            // A failed read left nothing to show, on any surface: try again.
            || (this.#retrySessionWhenVisible && this.#snapshot.status === 'error')
          )
        ) {
          this.#reloadAmbientSession();
        }
      }),
    ];

    void this.#refreshPersistentDpopState();

    if (this.#adoptGrantedStorageAccessOnStart && this.#isEmbeddedSurface()) {
      this.#discoverStorageAccess();
    }

    const restored = this.#ports.navigation.readStoredRedirectResult();
    const scope = this.#runner.runSync(Scope.make());
    const restore = this.#runner.runSync(Scope.provide(FiberHandle.make(), scope));
    this.#run = { scope, restore };
    if (restored) {
      // Runs after `start` returns, so subscribers see the restored flow begin.
      const resume = Effect.yieldNow.pipe(Effect.andThen(Effect.sync(() => {
        if (this.#started) this.#startRestoredResult(restored);
      })));
      FiberHandle.setUnsafe(restore, fork(resume, { runner: this.#runner }));
    }
  }

  /** Waits on the facade's clock; aborting `signal` ends the wait with its reason. */
  #delay(delayMs: number, signal: AbortSignal): Promise<void> {
    return runPromise(untilAborted(Effect.sleep(delayMs), signal, cancellationReason), { runner: this.#runner });
  }

  stop(): void {
    if (!this.#started) return;
    this.#started = false;
    const run = this.#run;
    this.#run = undefined;
    if (run) fork(Scope.close(run.scope, Exit.void), { runner: this.#runner });
    for (const unsubscribe of this.#stopSubscriptions.splice(0)) unsubscribe();
    this.#sessionLifetime.abort(new DOMException('Auth facade disposed', 'AbortError'));
    this.#invalidateSessionRequest();
    this.#invalidateConsumerRequirement();
    this.#coordinator.cancel('disposed');
    this.#primarySessionAdoptionController?.abort(
      new DOMException('Auth facade disposed', 'AbortError'),
    );
    this.#primarySessionAdoptionController = undefined;
    this.#primarySessionAdoption = undefined;
    this.#logoutController?.abort(new DOMException('Auth facade disposed', 'AbortError'));
    this.#logoutController = undefined;
    this.#dropDpopMemory();
  }

  setSurface(surface: AuthSurface): void {
    if (surface === this.#surface) return;
    this.#sessionLifetime.abort(new DOMException('Auth surface replaced', 'AbortError'));
    this.#sessionLifetime = new AbortController();
    this.#invalidateSessionRequest();
    this.#primarySessionAdoptionController?.abort();
    this.#primarySessionAdoption = undefined;
    this.#primarySessionAdoptionController = undefined;
    this.#invalidateConsumerRequirement();
    this.#coordinator.cancel('replaced');
    this.#clearConsumerCredentials();
    this.#consumerExchangePromises.clear();
    this.#surface = surface;
    if (
      this.#started
      && this.#adoptGrantedStorageAccessOnStart
      && this.#isEmbeddedSurface()
    ) {
      this.#discoverStorageAccess();
    }
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  subscribeSessionChanges(
    listener: (session: AuthenticatedSession | undefined) => void,
  ): () => void {
    this.#sessionListeners.add(listener);
    return () => this.#sessionListeners.delete(listener);
  }

  subscribeLoginResults(
    listener: (result: BrowserAuthLoginResult) => void,
  ): () => void {
    this.#loginResultListeners.add(listener);
    return () => this.#loginResultListeners.delete(listener);
  }

  getSnapshot(): BrowserAuthSnapshot {
    return this.#snapshot;
  }

  loadSession(
    options: Readonly<{ force?: boolean }> = {},
  ): Promise<BrowserAuthSessionResult> {
    return runPromise(Effect.gen({ self: this }, function* () {
      const outcome = options.force
        ? (yield* portStep(() => this.#reloadSession()))
        : (yield* portStep(() => this.#loadSession()));
      return this.#publicSessionResult(outcome);
    }));
  }

  requireSession(): Promise<BrowserAuthSessionResult> {
    return runPromise(Effect.gen({ self: this }, function* () {
      const session = this.#session;
      if (session && this.#hasValidCookieSession()) return { kind: 'authenticated', session };
      return this.#publicSessionResult((yield* portStep(() => this.#loadSession())));
    }));
  }

  requireConsumer(
    consumerPolicyId: ConsumerPolicyId,
  ): Promise<BrowserAuthConsumerResult> {
    return runPromise(Effect.gen({ self: this }, function* () {
      if (this.#hasValidCookieSession()) {
        return { kind: 'authorized' };
      }
      if (
        this.#surface !== 'wiki-iframe'
        || this.#ports.externalBrowser.currentCapability() !== null
      ) {
        return yield* portStep(() => this.#resolveConsumerRequirement(consumerPolicyId));
      }

      const requirement = this.#beginConsumerRequirement();
      return yield* Effect.raceFirst(
        portStep(() => this.#resolveConsumerRequirement(consumerPolicyId, requirement)),
        portStep(() => this.#waitForConsumerRequirementDeadline(requirement)),
      ).pipe(
        Effect.ensuring(Effect.sync(() => {
          this.#finishConsumerRequirement(requirement);
        })),
      );
    }));
  }

  #resolveConsumerRequirement(
    consumerPolicyId: ConsumerPolicyId,
    requirement?: ConsumerRequirement,
  ): Promise<BrowserAuthConsumerResult> {
    return runPromise(Effect.gen({ self: this }, function* () {
      let observedSession: SessionLoadOutcome | undefined;
      if (this.#snapshot.status !== 'unauthenticated') {
        const session = yield* portStep(() => this.#loadSession(
          requirement ? { signal: requirement.controller.signal } : undefined,
        ));
        const interrupted = this.#consumerRequirementInterruption(requirement);
        if (interrupted) return interrupted;
        observedSession = session;
        if (session.kind === 'authenticated') return this.#publicConsumerResult(session);
        if (session.kind === 'failure') return this.#publicConsumerResult(session);
      }

      // Missing optional DPoP storage must not block the normal Cookie login
      // action. Supported storage that fails remains a typed, fail-closed error.
      if (this.#ports.dpopStorage.isSupported()) {
        const persistent = yield* portStep(() => this.#refreshPersistentDpopState());
        const interrupted = this.#consumerRequirementInterruption(requirement);
        if (interrupted) return interrupted;
        if ('kind' in persistent) {
          this.#notifyFailure(persistent);
          return this.#consumerFailure(persistent);
        }
        const authorization = this.#persistentConsumerAuthorization(consumerPolicyId);
        if (authorization) {
          return { kind: 'authorized', authorization };
        }
        if (persistent.credential && this.#persistentDpopMetadata) {
          const reason = this.#persistentDpopMetadata.consumerPolicyIds.includes(
            consumerPolicyId,
          )
            ? 'reauth-required'
            : 'consumer-not-authorized';
          return this.#consumerFailure({ kind: 'terminal', stage: 'grant-exchange', reason });
        }
      }

      const outcome = observedSession ?? (yield* portStep(() => (requirement
        ? this.#reloadSession({
            signal: requirement.controller.signal,
            requireFreshResponse: true,
          })
        : this.#loadSession())));
      const sessionInterrupted = this.#consumerRequirementInterruption(requirement);
      if (sessionInterrupted) return sessionInterrupted;
      return this.#publicConsumerResult(outcome);
    }));
  }

  openTopLevelWorkshop(returnTo: string): boolean {
    return this.#surface === 'workshop-tavern-iframe'
      && this.#ports.externalBrowser.openWorkshop(returnTo);
  }

  startLogin(
    intent: BrowserAuthLoginIntent,
    options: BrowserAuthLoginOptions = {},
  ): void {
    if (
      options.consumerPolicyId
      && this.#attempt?.flow.isActive()
      && this.#attempt.meta.surface === 'wiki-iframe'
    ) return;
    this.#invalidateConsumerRequirement();
    const configuredSurface = this.#surface;
    const embedded = isEmbeddedAuthSurface(configuredSurface);
    const bridge = embedded ? this.#ports.externalBrowser.currentCapability() : null;
    const surface = configuredSurface === 'wiki-iframe' && bridge
      ? 'tauri-wiki-iframe'
      : configuredSurface;
    const returnTo = this.#resolveReturnTo(surface, options.returnTo);
    const meta: FlowMeta = {
      intent,
      plan: selectCookieAuthPlan({
        surface,
        externalBrowser: bridge !== null,
        prefersRedirect: !embedded && this.#ports.navigation.prefersRedirect(),
      }),
      protocolSurface: embedded ? 'embed' : intent,
      returnTo: returnTo ?? this.#ports.navigation.currentReturnTo(),
      surface,
    };
    const flow = this.#beginFlow(meta, 'probing');
    if (!returnTo) {
      flow.fail({ kind: 'terminal', stage: 'navigation', reason: 'invalid-request' });
      return;
    }
    const consumerPolicyId = options.consumerPolicyId ?? null;
    if (!embedded || (
      !bridge && !consumerPolicyId && surface !== 'workshop-tavern-iframe'
    )) {
      this.#startCookieNavigation(flow, meta);
      return;
    }
    const attempt: RelayAttempt = { kind: 'relay', flow, meta, resultAccepted: false };
    this.#attempt = attempt;
    if (bridge) {
      void this.#runLoginPreflight(flow, attempt, meta, consumerPolicyId, bridge);
      return;
    }
    flow.setDeadline(this.#ports.clock.now() + EMBED_AUTH_RESULT_POLL_TIMEOUT_MS, {
      kind: 'retryable', stage: 'navigation', reason: 'deadline-exceeded',
    });
    // Request on the login gesture. Wiki must navigate inside a granted WebKit
    // fulfillment callback; Workshop prepares a bound GET for a fresh click.
    const requested = this.#ports.storageAccess.request((storage) => {
      if (!flow.isActive()) return;
      if (storage.granted && surface !== 'workshop-tavern-iframe') {
        this.#startCookieNavigation(flow, meta, storage);
      } else {
        void this.#runLoginPreflight(flow, attempt, meta, consumerPolicyId, null, storage.granted);
      }
    });
    fork(awaitPort(requested).pipe(Effect.catch((error) => Effect.sync(() => {
      if (flow.isActive()) flow.fail({
        kind: 'terminal', stage: 'capability-probe', reason: 'storage-unavailable', diagnostics: { error },
      });
    }))), { runner: this.#runner });
  }

  fetchConsumer(
    consumerPolicyId: ConsumerPolicyId,
    input: string | URL,
    init: RequestInit = {},
  ): Promise<Response> {
    return runPromise(Effect.gen({ self: this }, function* () {
      const origin = this.#ports.navigation.currentOrigin();
      let url: URL;
      try {
        url = new URL(typeof input === 'string' ? input : input.toString(), origin);
      } catch {
        return new Response(null, { status: 400 });
      }
      const method = (init.method ?? 'GET').toUpperCase();
      if (
        url.origin !== origin
        || !isDpopConsumerRequest(
          consumerPolicyId,
          method,
          `${url.pathname}${url.search}`,
        )
      ) {
        return new Response(null, { status: 403 });
      }

      const headers = new Headers(init.headers);
      if (headers.has('Authorization') || headers.has('DPoP')) {
        return new Response(null, { status: 400 });
      }
      const requestInit: RequestInit = {
        ...init,
        method,
        headers,
      };

      if (this.#hasValidCookieSession()) {
        return yield* portStep(() => this.#ports.dpop.request(url.toString(), {
          ...requestInit,
          credentials: 'include',
        }));
      }

      if (this.#snapshot.status !== 'unauthenticated') {
        const session = yield* portStep(() => this.#loadSession());
        if (session.kind === 'authenticated') {
          return yield* portStep(() => this.#ports.dpop.request(url.toString(), {
            ...requestInit,
            credentials: 'include',
          }));
        }
        if (session.kind === 'failure' || session.kind === 'superseded') {
          return new Response(null, { status: 503 });
        }
      }

      const persistent = yield* portStep(() => this.#refreshPersistentDpopState());
      if ('kind' in persistent) return new Response(null, { status: 503 });
      if (!persistent.credential) return new Response(null, { status: 401 });
      if (
        !this.#persistentDpopMetadata?.consumerPolicyIds.includes(consumerPolicyId)
      ) {
        return this.#tokenExchangeErrorResponse('consumer-not-authorized');
      }

      const exchanged = yield* portStep(() => this.#exchangeDpopAccessToken(consumerPolicyId));
      if (exchanged.kind === 'response') return exchanged.response;
      let credential = exchanged.credential;
      let response = yield* portStep(() => this.#sendDpopConsumerRequest(
        credential,
        url,
        requestInit,
      ));
      if (response.status !== 401) return response;
      const rejected = response;
      // Cancelling the rejected 401 body only frees the stream before the retry; the retry's response is what the caller receives.
      fork(portStep(() => rejected.body?.cancel()).pipe(Effect.ignore), { runner: this.#runner });

      const current = this.#consumerCredentials.get(consumerPolicyId);
      if (current?.accessToken === credential.accessToken) {
        this.#removeConsumerCredential(consumerPolicyId);
      }
      const recovery = yield* portStep(() => this.#exchangeDpopAccessToken(consumerPolicyId));
      if (recovery.kind === 'response') return recovery.response;
      credential = recovery.credential;
      response = yield* portStep(() => this.#sendDpopConsumerRequest(
        credential,
        url,
        requestInit,
      ));
      return response;
    }));
  }

  cancelLogin(): void {
    this.#invalidateConsumerRequirement();
    this.#coordinator.cancel('dismissed');
  }

  expireSession(): void {
    this.#invalidateConsumerRequirement();
    this.#invalidateSessionRequest();
    this.#clearConsumerCredentials();
    void this.#applySession({ authenticated: false, reason: 'unknown' });
  }

  logout(): Promise<BrowserAuthLogoutResult> {
    return runPromise(Effect.gen({ self: this }, function* () {
      this.#invalidateConsumerRequirement();
      this.#coordinator.cancel('replaced');
      this.#invalidateSessionRequest();
      const generation = this.#sessionRequestGeneration;
      const rejectedGeneration = this.#persistentDpopState?.generation;
      this.#dropDpopMemory();
      this.#logoutController?.abort(new DOMException('Logout replaced', 'AbortError'));
      const controller = new AbortController();
      this.#logoutController = controller;
      const isCurrent = () => !controller.signal.aborted
        && this.#logoutController === controller
        && generation === this.#sessionRequestGeneration;
      const failed = (failure: AuthAdapterFailure): BrowserAuthLogoutResult => {
        this.#notifyFailure(failure);
        return {
          kind: 'failure',
          failure,
          presentation: presentAuthFailure(failure, {
            ...this.#presentationContext(), operation: 'logout',
          }),
        };
      };
      const superseded = (): BrowserAuthLogoutResult => failed({
        kind: 'terminal', stage: 'session-confirmation', reason: 'session-superseded',
      });
      return yield* Effect.gen({ self: this }, function* () {
        if (this.#ports.dpopStorage.isSupported()) {
          const cleared = yield* portStep(() => this.#ports.dpopStorage.clear());
          if (!isCurrent()) return superseded();
          if (cleared.kind === 'failure') {
            if (rejectedGeneration) this.#rejectPersistentDpopGeneration(rejectedGeneration);
            return failed(storageFailure(cleared));
          }
          this.#adoptPersistentDpopState(cleared.state);
          // Other tabs adopt the cleared DPoP state now, but still read a valid
          // Cookie until the logout request deletes it.
          if (cleared.kind === 'committed') this.#ports.sessionBroadcast.broadcast();
        }
        const outcome = yield* portStep(() => this.#ports.http.logout(controller.signal));
        if (!isCurrent()) return superseded();
        if (outcome.kind === 'failure') return failed(outcome.failure);

        // A successful response cannot prove that the browser accepted Cookie
        // deletion. Read the server again without joining an older session request.
        const confirmation = yield* portStep(() => this.#ports.http.readSession(controller.signal));
        if (!isCurrent()) return superseded();
        if (confirmation.kind === 'failure') return failed(confirmation.failure);
        // Persistent credentials were already cleared above; commit the confirmed
        // Cookie state synchronously so a newer login cannot be overwritten.
        this.#invalidateSessionRequest();
        this.#commitSession(confirmation.value);
        if (confirmation.value.authenticated) {
          return failed(unexpectedFailure('session-confirmation'));
        }
        // Only confirmed Cookie deletion lets other tabs reread a logged-out session.
        this.#ports.sessionBroadcast.broadcast();
        return { kind: 'success' } as const;
      }).pipe(
        failWithRecordedDefects,
        Effect.catch((error) => Effect.gen({ self: this }, function* () {
          return isCurrent() ? failed(unexpectedFailure('session-confirmation', error)) : superseded();
        })),
        Effect.ensuring(Effect.sync(() => {
          if (this.#logoutController === controller) this.#logoutController = undefined;
        })),
      );
    }));
  }

  #beginFlow(
    meta: FlowMeta,
    phase: Exclude<AuthFlowPhase, 'idle' | 'failed' | 'cancelled'>,
  ): AuthFlowHandle<BrowserAuthLoginResult> {
    this.#logoutController?.abort(new DOMException('Login replaced logout', 'AbortError'));
    const flow = this.#coordinator.begin(phase);
    this.#flowMeta.set(flow.generation, meta);
    return flow;
  }

  #beginConsumerRequirement(): ConsumerRequirement {
    this.#invalidateConsumerRequirement();
    const controller = new AbortController();
    const requirement = {
      controller,
      generation: this.#consumerRequirementGeneration,
    };
    this.#consumerRequirement = requirement;
    return requirement;
  }

  #finishConsumerRequirement(requirement: ConsumerRequirement): void {
    if (this.#consumerRequirement !== requirement) return;
    this.#consumerRequirement = undefined;
    requirement.controller.abort(
      new DOMException('Consumer requirement completed', 'AbortError'),
    );
  }

  #invalidateConsumerRequirement(): void {
    this.#consumerRequirement?.controller.abort(
      new DOMException('Consumer requirement replaced', 'AbortError'),
    );
    this.#consumerRequirement = undefined;
    this.#consumerRequirementGeneration += 1;
  }

  #consumerFailure(
    failure: AuthAdapterFailure,
  ): Extract<BrowserAuthConsumerResult, { kind: 'failure' }> {
    return {
      kind: 'failure',
      failure,
      presentation: presentAuthFailure(failure, this.#presentationContext()),
    };
  }

  #consumerRequirementInterruption(
    requirement?: ConsumerRequirement,
  ): Extract<BrowserAuthConsumerResult, { kind: 'failure' | 'superseded' }>
    | undefined {
    if (!requirement) return undefined;
    if (requirement.generation !== this.#consumerRequirementGeneration) {
      return { kind: 'superseded' };
    }
    if (!requirement.controller.signal.aborted) return undefined;
    return this.#consumerFailure({
      kind: 'retryable',
      stage: 'capability-probe',
      reason: 'deadline-exceeded',
    });
  }

  #waitForConsumerRequirementDeadline(
    requirement: ConsumerRequirement,
  ): Promise<Extract<BrowserAuthConsumerResult, { kind: 'failure' | 'superseded' }>> {
    return runPromise(Effect.gen({ self: this }, function* () {
      // The wait fails only when the requirement ends first, which supersedes its deadline.
      const waited = yield* Effect.result(portStep(() => this.#delay(
        AUTH_PREFLIGHT_TIMEOUT_MS,
        requirement.controller.signal,
      )));
      if (waited._tag === 'Failure') return { kind: 'superseded' };
      if (requirement.generation !== this.#consumerRequirementGeneration) {
        return { kind: 'superseded' };
      }
      return this.#consumerFailure({
        kind: 'retryable',
        stage: 'capability-probe',
        reason: 'deadline-exceeded',
      });
    }));
  }

  #runLoginPreflight(
    flow: AuthFlowHandle<BrowserAuthLoginResult>,
    attempt: RelayAttempt,
    initialMeta: FlowMeta,
    consumerPolicyId: ConsumerPolicyId | null,
    bridge: ReturnType<BrowserAuthPorts['externalBrowser']['currentCapability']>,
    storageAccessGranted = false,
  ): Promise<void> {
    return runPromise(Effect.gen({ self: this }, function* () {
      flow.setDeadline(this.#ports.clock.now() + AUTH_PREFLIGHT_TIMEOUT_MS, {
        kind: 'retryable', stage: 'session-confirmation', reason: 'deadline-exceeded',
      });
      const existingSession = yield* portStep(() => this.#reloadSession({
        signal: flow.signal,
        requireFreshResponse: true,
      }));
      if (!flow.isActive()) return;
      if (existingSession.kind === 'authenticated') {
        let session = existingSession.session;
        if (initialMeta.surface === 'workshop-tavern-iframe' && !bridge && storageAccessGranted) {
          const adoption = yield* portStep(() => this.#adoptPrimarySession({
            requireFreshResponse: true,
            signal: flow.signal,
          }));
          if (!flow.isActive()) return;
          if (!adoption.sessionReady || !adoption.session) {
            flow.fail(adoption.failure ?? unexpectedFailure('session-confirmation'));
            return;
          }
          session = adoption.session;
        }
        flow.complete({
          kind: 'authenticated',
          intent: initialMeta.intent,
          session,
        });
        return;
      }
      if (existingSession.kind === 'failure') {
        flow.fail(existingSession.failure);
        return;
      }
      if (existingSession.kind === 'superseded') {
        flow.fail(sessionFailure(existingSession));
        return;
      }

      flow.setDeadline(
        this.#ports.clock.now() + AUTH_PREFLIGHT_TIMEOUT_MS,
        {
          kind: 'retryable',
          stage: 'capability-probe',
          reason: 'deadline-exceeded',
        },
      );
      const probe = yield* portStep(() => this.#ports.http.probeEmbedCookie(flow.signal));
      if (!flow.isActive()) return;
      if (probe.kind === 'success') {
        if (bridge || initialMeta.surface === 'workshop-tavern-iframe') {
          flow.transition('authorizing');
          this.#runExternalLogin(flow, attempt, initialMeta, bridge);
        } else {
          flow.setDeadline(this.#ports.clock.now() + EMBED_AUTH_RESULT_POLL_TIMEOUT_MS, {
            kind: 'retryable', stage: 'navigation', reason: 'deadline-exceeded',
          });
          yield* this.#waitForLoginGesture(attempt, () => {
            this.#startCookieNavigation(flow, initialMeta, { attempted: false, granted: false });
            return true;
          });
        }
        return;
      }
      if (probe.failure.kind !== 'capability-unavailable' || !consumerPolicyId) {
        flow.fail(probe.failure);
        return;
      }

      const plan = selectDpopAuthPlan({
        surface: initialMeta.surface,
        consumerPolicyId,
        dpopSupported: this.#ports.dpop.isSupported(),
        externalBrowser: bridge !== null,
      });
      if (!plan) {
        flow.fail(probe.failure);
        return;
      }

      const meta: FlowMeta = { ...initialMeta, plan };
      attempt.meta = meta;
      this.#flowMeta.set(flow.generation, meta);
      flow.transition('establishing-session');
      const baseline = yield* portStep(() => this.#refreshPersistentDpopState());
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
        attemptId: this.#ports.navigation.createRequestId(),
        consumerPolicyId,
        jkt: keyResult.value.jkt,
        legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      } satisfies BoundDpopAttempt;
      let boundAttempt: BoundDpopAttemptEnvelope;
      try {
        boundAttempt = encodeBoundDpopAttempt(binding);
      } catch (error) {
        flow.fail({
          kind: 'terminal',
          stage: 'attempt-create',
          reason: 'invalid-request',
          diagnostics: { error },
        });
        return;
      }
      const createdResult = yield* portStep(() => this.#ports.http.createDpopAttempt(
        boundAttempt,
        flow.signal,
      ));
      if (!flow.isActive()) return;
      if (createdResult.kind === 'failure') {
        flow.fail(createdResult.failure);
        return;
      }
      const created = createdResult.value;
      const settled = yield* this.#awaitBoundAttempt(flow, attempt, bridge, {
        created,
        accepted: sameBoundDpopAttempt(created.attempt.data, binding)
          && startsAttempt(created.startUrl, this.#ports.navigation.currentOrigin(), {
            mode: 'dpop', attemptId: binding.attemptId,
          }),
        refusal: 'invalid-credential',
        noticeKey: 'completeAuthorization',
        poll: () => this.#ports.http.pollDpopAttempt(boundAttempt, created.pollSecret, flow.signal),
      });
      if (settled?.status !== 'succeeded') return;

      const grantMetadata = decodeDpopGrantMetadata(settled.grant);
      const grantNowSeconds = Math.floor(this.#ports.clock.now() / 1_000);
      if (
        grantMetadata === null
        || grantMetadata.issuedAt > grantNowSeconds + CLIENT_CLOCK_SKEW_TOLERANCE_MS / 1_000
        || grantMetadata.expiresAt <= grantNowSeconds
        || grantMetadata.jkt !== binding.jkt
        || !grantMetadata.consumerPolicyIds.includes(consumerPolicyId)
        || !sameBoundDpopAttempt(settled.attempt.data, binding)
      ) {
        flow.fail({
          kind: 'terminal',
          stage: 'credential-establishment',
          reason: 'invalid-credential',
        });
        return;
      }
      const credential = Object.freeze({
        ...keyResult.value.key,
        grant: settled.grant,
      }) satisfies AuthDpopPersistentCredential;
      const installed = yield* portStep(() => this.#ports.dpopStorage.writeCredential(
        baseline.generation,
        credential,
      ));
      if (!flow.isActive()) {
        if (installed.kind === 'committed') {
          const baselineCredential = baseline.credential;
          const restored = baselineCredential
            ? (yield* portStep(() => this.#ports.dpopStorage.writeCredential(
                installed.state.generation,
                baselineCredential,
              )))
            : (yield* portStep(() => this.#ports.dpopStorage.clear(installed.state.generation)));
          if (restored.kind !== 'failure') {
            this.#adoptPersistentDpopState(restored.state);
          } else {
            this.#notifyFailure(storageFailure(restored));
            this.#dropDpopMemory();
          }
        }
        return;
      }
      if (installed.kind === 'failure') {
        flow.fail(storageFailure(installed));
        return;
      }
      if (installed.kind === 'superseded') {
        this.#adoptPersistentDpopState(installed.state);
        flow.fail({
          kind: 'terminal',
          stage: 'credential-storage',
          reason: 'session-superseded',
        });
        return;
      }
      this.#adoptPersistentDpopState(installed.state);
      this.#ports.sessionBroadcast.broadcast();
      const authorization = this.#persistentConsumerAuthorization(consumerPolicyId);
      if (!authorization) {
        flow.fail({
          kind: 'terminal',
          stage: 'credential-storage',
          reason: 'invalid-credential',
        });
        return;
      }
      attempt.resultAccepted = true;
      flow.complete({
        kind: 'authorized',
        intent: initialMeta.intent,
        authorization,
      });
    }).pipe(
      failWithRecordedDefects,
      Effect.catch((error) => Effect.sync(() => {
        if (!flow.isActive() || flow.signal.aborted || isAbortError(error)) return;
        flow.fail(unexpectedFailure('result-poll', error));
      })),
    ));
  }

  /**
   * Opens a created attempt's start URL and polls the attempt until it
   * settles. Returns the poll that delivered a result; undefined means that
   * the flow has already ended, as a cancelled, failed or expired attempt ends it.
   */
  #awaitBoundAttempt<Result extends Readonly<{ status: string }>>(
    flow: AuthFlowHandle<BrowserAuthLoginResult>,
    attempt: RelayAttempt,
    bridge: ExternalAuthBridge | null,
    bound: Readonly<{
      created: Readonly<{ expiresAt: string; startUrl: string }>;
      /** Whether the response names the attempt this page asked for. */
      accepted: boolean;
      /** Why the flow fails when the response is not accepted or has no usable deadline. */
      refusal: 'unauthorized' | 'invalid-credential';
      noticeKey: AuthMessageKey;
      poll(): Promise<AuthHttpResult<Result>>;
    }>,
  ): Effect.Effect<Result | undefined, unknown> {
    return Effect.gen({ self: this }, function* () {
      const { startUrl } = bound.created;
      const deadline = validFutureDeadline(bound.created.expiresAt, this.#ports.clock.now());
      if (deadline === null || !bound.accepted) {
        flow.fail({ kind: 'terminal', stage: 'attempt-create', reason: bound.refusal });
        return undefined;
      }
      flow.setDeadline(deadline, ATTEMPT_RESULT_EXPIRED);
      const navigated = bridge
        ? this.#ports.externalBrowser.open(bridge, startUrl)
        : (yield* this.#waitForLoginGesture(
            attempt,
            () => this.#ports.navigation.submitAuthAttempt(startUrl),
          ));
      if (!flow.isActive()) return undefined;
      if (!navigated) {
        flow.fail({ kind: 'terminal', stage: 'navigation', reason: 'navigation-unavailable' });
        return undefined;
      }
      if (bridge) this.#failWhenHostOpenFails(flow, bridge);
      this.#setFlow({
        generation: flow.generation,
        phase: 'waiting-result',
        noticeKey: bound.noticeKey,
      });

      let delayMs = EMBED_AUTH_RESULT_POLL_INITIAL_DELAY_MS;
      while (flow.isActive()) {
        yield* portStep(() => this.#delay(jitteredPollDelay(delayMs), flow.signal));
        if (!flow.isActive()) return undefined;
        const polled = yield* portStep(() => bound.poll());
        if (!flow.isActive()) return undefined;
        if (polled.kind === 'failure' || polled.value.status === 'pending') {
          if (!this.#continueResultPoll(flow, deadline, polled)) return undefined;
          delayMs = Math.min(delayMs * 2, EMBED_AUTH_RESULT_POLL_MAX_DELAY_MS);
          continue;
        }
        if (polled.value.status === 'cancelled') {
          this.#completeUserCancelled(flow, attempt.meta.intent);
          return undefined;
        }
        if (polled.value.status === 'failed') {
          flow.fail({ kind: 'terminal', stage: 'oauth-callback', reason: 'invalid-credential' });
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

  #waitForLoginGesture(attempt: RelayAttempt, navigate: () => boolean): Effect.Effect<boolean> {
    const { flow } = attempt;
    return Effect.callback<boolean>((resume) => {
      const cancelled = () => resume(Effect.succeed(false));
      flow.signal.addEventListener('abort', cancelled, { once: true });
      attempt.authorize = () => {
        attempt.authorize = undefined;
        flow.signal.removeEventListener('abort', cancelled);
        // Invoke navigation on the continuation click, before resolving the
        // promise that resumes bound-attempt polling.
        flow.transition('authorizing');
        // A refused navigation returns false; one that throws is a bug, which fails the flow with it.
        resume(this.#runner.runSync(Effect.exit(Effect.sync(navigate))));
      };
      this.#setFlow({
        generation: flow.generation,
        phase: 'authorizing',
        continuation: 'authorize',
        noticeKey: 'ready',
      });
    });
  }

  #startCookieNavigation(
    flow: AuthFlowHandle<BrowserAuthLoginResult>,
    meta: FlowMeta,
    storageAccess?: StorageAccessResult,
  ): void {
    if (meta.plan.navigation === 'redirect') {
      this.#ports.navigation.storePendingRedirect({
        surface: meta.protocolSurface,
        returnTo: meta.returnTo,
      });
      if (!this.#ports.navigation.submitLoginForm({
        surface: meta.protocolSurface,
        mode: 'redirect',
        returnTo: meta.returnTo,
        legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      })) {
        flow.fail({
          kind: 'terminal',
          stage: 'navigation',
          reason: 'navigation-unavailable',
        });
        return;
      }
      flow.complete({ kind: 'redirected', intent: meta.intent }, 'cancelled');
      return;
    }
    if (meta.plan.navigation !== 'popup') {
      flow.fail({
        kind: 'terminal',
        stage: 'navigation',
        reason: 'navigation-unavailable',
      });
      return;
    }
    const attempt: PopupAttempt = {
      kind: 'popup',
      flow,
      meta,
      popup: null,
      requestId: this.#ports.navigation.createRequestId(),
      navigationStarted: false,
      resultAccepted: false,
    };
    this.#attempt = attempt;
    flow.transition('authorizing');
    flow.setDeadline(this.#ports.clock.now() + EMBED_AUTH_RESULT_POLL_TIMEOUT_MS, {
      kind: 'retryable',
      stage: 'result-poll',
      reason: 'deadline-exceeded',
    });
    if (meta.protocolSurface !== 'embed') {
      this.#submitPopupLogin(attempt);
      return;
    }
    if (storageAccess) {
      attempt.storageAccess = Promise.resolve(storageAccess);
      this.#submitPopupLogin(attempt);
      return;
    }
    // Navigate inside the native Storage Access fulfillment handler. Wrapping
    // that promise in another async function can lose WebKit's user gesture.
    attempt.storageAccess = this.#ports.storageAccess.request((result) => {
      if (!flow.isActive()) return;
      if (result.granted || !result.attempted) {
        this.#submitPopupLogin(attempt);
      } else {
        this.#setFlow({
          generation: flow.generation,
          phase: 'authorizing',
          continuation: 'authorize',
          noticeKey: 'embeddedStorageNotGranted',
        });
      }
    });
    fork(awaitPort(attempt.storageAccess).pipe(Effect.catch((error) => Effect.sync(() => {
      if (!flow.isActive()) return;
      this.#notifyFailure(unexpectedFailure('capability-probe', error));
      this.#setFlow({
        generation: flow.generation,
        phase: 'authorizing',
        continuation: 'authorize',
        noticeKey: 'storageIncomplete',
      });
    }))), { runner: this.#runner });
  }

  #submitPopupLogin(attempt: PopupAttempt): void {
    const { flow, meta } = attempt;
    if (!flow.isActive() || attempt.navigationStarted) return;
    // Mark before submission so a synchronous adapter event cannot start twice.
    attempt.navigationStarted = true;
    if (!this.#ports.navigation.submitLoginForm({
      surface: meta.protocolSurface,
      mode: 'popup',
      returnTo: meta.returnTo,
      requestId: attempt.requestId,
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    })) {
      flow.fail({
        kind: 'terminal',
        stage: 'navigation',
        reason: 'navigation-unavailable',
      });
      return;
    }
    this.#showSessionContinuation(attempt);
    void this.#waitForEmbedSession(attempt);
  }

  #showSessionContinuation(attempt: PopupAttempt, noticeKey?: AuthMessageKey): void {
    if (!attempt.flow.isActive()) return;
    this.#setFlow({
      generation: attempt.flow.generation,
      phase: 'waiting-result',
      continuation: 'confirm-session',
      noticeKey: noticeKey ?? 'returnAfterAuthorization',
    });
  }

  continueLogin(): void {
    const attempt = this.#attempt;
    const continuation = this.#snapshot.flow.continuation;
    if (attempt?.kind === 'relay' && attempt.flow.isActive() && continuation === 'authorize') {
      attempt.authorize?.();
      return;
    }
    if (
      !attempt
      || attempt.kind !== 'popup'
      || !attempt.flow.isActive()
      || !continuation
    ) return;
    if (continuation === 'authorize') {
      this.#submitPopupLogin(attempt);
      return;
    }
    attempt.flow.transition('verifying-session');
    // A fresh gesture can now grant access after first-party OAuth interaction.
    attempt.storageAccess = attempt.meta.protocolSurface === 'embed'
      ? this.#ports.storageAccess.request()
      : Promise.resolve({ attempted: false, granted: false });
    void (() => runPromise(Effect.gen({ self: this }, function* () {
      const storage = yield* portStep(() => attempt.storageAccess);
      if (!attempt.flow.isActive()) return;
      const ready = storage?.granted
        ? (yield* portStep(() => this.#adoptPrimarySession({
            requireFreshResponse: true,
            signal: attempt.flow.signal,
          }))).sessionReady
        : (yield* portStep(() => this.#reloadSession({
            signal: attempt.flow.signal,
            requireFreshResponse: true,
          }))).kind === 'authenticated';
      if (!attempt.flow.isActive()) return;
      if (!ready) {
        this.#showSessionContinuation(
          attempt,
          'sessionNotReceived',
        );
        return;
      }
      attempt.resultAccepted = true;
      yield* portStep(() => this.#finishAuthResult(
        attempt.flow,
        attempt.meta,
        {
          type: AUTH_POPUP_MESSAGE_TYPE,
          ok: true,
          surface: attempt.meta.protocolSurface,
        },
        { embedSessionReady: attempt.meta.protocolSurface === 'embed' },
      ));
    }).pipe(
      failWithRecordedDefects,
      Effect.catch((error) => Effect.sync(() => {
        if (!attempt.flow.isActive() || isAbortError(error)) return;
        // The flow stays open for another confirmation, so report its cause now.
        this.#notifyFailure(unexpectedFailure('session-confirmation', error));
        this.#showSessionContinuation(attempt, 'sessionUnconfirmed');
      })),
    )))();
  }

  #runExternalLogin(
    flow: AuthFlowHandle<BrowserAuthLoginResult>,
    attempt: RelayAttempt,
    meta: FlowMeta,
    bridge: ReturnType<BrowserAuthPorts['externalBrowser']['currentCapability']>,
  ): void {
    void (() => runPromise(Effect.gen({ self: this }, function* () {
      const createdResult = yield* portStep(() => this.#ports.http.createExternalAttempt(
        meta.returnTo,
        DAOYUAN_WIKI_LEGAL_VERSION,
        flow.signal,
      ));
      if (!flow.isActive()) return;
      if (createdResult.kind === 'failure') {
        flow.fail(createdResult.failure);
        return;
      }
      const created = createdResult.value;
      const settled = yield* this.#awaitBoundAttempt(flow, attempt, bridge, {
        created,
        accepted: startsAttempt(created.startUrl, this.#ports.navigation.currentOrigin(), {
          surface: 'embed', mode: 'external', returnTo: meta.returnTo, attemptId: created.attemptId,
        }),
        refusal: 'unauthorized',
        noticeKey: bridge ? 'systemBrowserRequested' : 'completeAuthorization',
        poll: () => this.#ports.http.pollExternalAttempt(created.attemptId, created.pollSecret, flow.signal),
      });
      if (settled?.status !== 'succeeded') return;
      attempt.resultAccepted = true;
      yield* portStep(() => this.#finishAuthResult(
        flow,
        meta,
        { type: AUTH_POPUP_MESSAGE_TYPE, ok: true, surface: 'embed' },
        { embedSessionReady: true },
      ));
    }).pipe(
      failWithRecordedDefects,
      Effect.catch((error) => Effect.sync(() => {
        if (!flow.isActive() || flow.signal.aborted || isAbortError(error)) return;
        flow.fail(unexpectedFailure('result-poll', error));
      })),
    )))();
  }

  #acceptAuthResult(
    attempt: PopupAttempt,
    result: ResolvedAuthResultMessage,
    completion: Readonly<{ embedSessionReady?: boolean }> = {},
  ): void {
    if (!attempt.flow.isActive() || attempt.resultAccepted) return;
    attempt.resultAccepted = true;
    void this.#finishAuthResult(attempt.flow, attempt.meta, result, completion);
  }

  #finishAuthResult(
    flow: AuthFlowHandle<BrowserAuthLoginResult>,
    meta: FlowMeta,
    result: ResolvedAuthResultMessage,
    completion: Readonly<{ embedSessionReady?: boolean }> = {},
  ): Promise<void> {
    return runPromise(Effect.gen({ self: this }, function* () {
      if (!flow.isActive()) return;
      if (!result.ok) {
        if (result.error === 'cancelled') {
          this.#completeUserCancelled(flow, meta.intent);
        } else {
          flow.fail({
            kind: 'terminal',
            stage: 'oauth-callback',
            reason: 'invalid-credential',
          });
        }
        return;
      }

      flow.transition('establishing-session');
      const attempt = this.#attempt?.flow.generation === flow.generation
        ? this.#attempt
        : undefined;
      const storageAccess = attempt?.kind === 'popup'
        ? (yield* portStep(() => attempt.storageAccess))
        : undefined;
      if (!flow.isActive()) return;
      let embedSessionReady = completion.embedSessionReady ?? false;
      if (result.surface === 'embed' && storageAccess?.granted && !embedSessionReady) {
        const adoption = attempt?.kind === 'popup'
          ? (yield* portStep(() => this.#adoptPrimarySession({
              requireFreshResponse: true,
              signal: flow.signal,
            })))
          : undefined;
        if (!adoption?.sessionReady) {
          if (flow.isActive()) {
            this.#failSessionConfirmation(flow, adoption?.failure ?? {
              kind: 'terminal',
              stage: 'credential-establishment',
              reason: 'invalid-credential',
            });
          }
          return;
        }
        embedSessionReady = true;
      }
      if (!flow.isActive()) return;

      if (result.surface === 'embed' && !embedSessionReady) {
        if (storageAccess?.granted || !result.grant) {
          this.#failSessionConfirmation(flow, {
            kind: 'terminal',
            stage: 'session-confirmation',
            reason: storageAccess?.granted ? 'session-invalid' : 'cookie-missing',
          });
          return;
        }
        const { grant } = result;
        const bootstrapped = yield* portStep(() => this.#ports.http.bootstrapEmbedSession(
          grant,
          flow.signal,
        ));
        if (!flow.isActive()) return;
        if (bootstrapped.kind === 'failure') {
          // Cookie guidance needs Cookie evidence; the session read after a
          // successful bootstrap supplies it, a failed bootstrap does not.
          this.#failSessionConfirmation(flow, bootstrapped.failure);
          return;
        }
      }
      if (!flow.isActive()) return;

      flow.transition('verifying-session');
      const sessionOutcome = attempt?.kind !== 'relay' && embedSessionReady && this.#session
        ? { kind: 'authenticated', session: this.#session } satisfies SessionLoadOutcome
        : (yield* portStep(() => this.#reloadSession({
            signal: flow.signal,
            requireFreshResponse: attempt?.kind === 'relay',
          })));
      if (!flow.isActive()) return;
      if (sessionOutcome.kind !== 'authenticated') {
        this.#failSessionConfirmation(flow, sessionFailure(sessionOutcome));
        return;
      }

      this.#ports.sessionBroadcast.broadcast();
      flow.complete({
        kind: 'authenticated',
        intent: meta.intent,
        session: sessionOutcome.session,
      });
    }).pipe(
      failWithRecordedDefects,
      Effect.catch((error) => Effect.sync(() => {
        if (!flow.isActive() || flow.signal.aborted || isAbortError(error)) return;
        this.#failSessionConfirmation(flow, unexpectedFailure('session-confirmation', error));
      })),
    ));
  }

  #failSessionConfirmation(
    flow: AuthFlowHandle<BrowserAuthLoginResult>,
    failure: AuthAdapterFailure,
  ): void {
    const attempt = this.#attempt;
    if (
      attempt?.kind === 'popup'
      && attempt.flow === flow
      && attempt.navigationStarted
    ) {
      // The flow stays open for manual recovery, so report its cause now.
      this.#notifyFailure(failure);
      this.#showSessionContinuation(
        attempt,
        presentAuthFailure(failure, {
          surface: attempt.meta.surface,
          navigation: 'popup',
          session: attempt.meta.plan.session,
        }).messageKey,
      );
      return;
    }
    flow.fail(failure);
  }

  #waitForEmbedSession(attempt: PopupAttempt): Promise<void> {
    return runPromise(Effect.gen({ self: this }, function* () {
      let popupClosedAt: number | undefined;
      let delayMs = EMBED_AUTH_RESULT_POLL_INITIAL_DELAY_MS;
      while (attempt.flow.isActive() && !attempt.resultAccepted) {
        yield* portStep(() => this.#delay(delayMs, attempt.flow.signal));
        if (!attempt.flow.isActive() || attempt.resultAccepted) return;
        const popupClosed = attempt.popup !== null
          && this.#ports.navigation.isPopupClosed(attempt.popup);
        if (attempt.popup !== null && !popupClosed) continue;
        if (popupClosed) popupClosedAt ??= this.#ports.clock.now();

        const storageAccess = yield* portStep(() => attempt.storageAccess);
        if (!attempt.flow.isActive() || attempt.resultAccepted) return;
        let sessionOutcome: SessionLoadOutcome | undefined;
        const resolved = storageAccess?.granted
          ? (yield* portStep(() => this.#adoptPrimarySession({ signal: attempt.flow.signal }))).sessionReady
          : (
              (sessionOutcome = yield* portStep(() => this.#loadSession({ force: true, signal: attempt.flow.signal })))
                .kind === 'authenticated'
            );
        if (!attempt.flow.isActive() || attempt.resultAccepted) return;
        if (resolved) {
          this.#acceptAuthResult(attempt, {
            type: AUTH_POPUP_MESSAGE_TYPE,
            ok: true,
            surface: attempt.meta.protocolSurface,
          }, { embedSessionReady: attempt.meta.protocolSurface === 'embed' });
          return;
        }
        if (sessionOutcome?.kind === 'failure') {
          this.#failSessionConfirmation(attempt.flow, sessionOutcome.failure);
          return;
        }
        if (
          popupClosedAt !== undefined
          && this.#ports.clock.now() - popupClosedAt >= EMBED_AUTH_RESULT_CLOSE_GRACE_MS
        ) {
          this.#completeUserCancelled(attempt.flow, attempt.meta.intent);
          return;
        }
        delayMs = Math.min(delayMs * 2, EMBED_AUTH_RESULT_POLL_MAX_DELAY_MS);
      }
    }).pipe(
      failWithRecordedDefects,
      Effect.catch((error) => Effect.sync(() => {
        if (!attempt.flow.isActive() || attempt.flow.signal.aborted || isAbortError(error)) return;
        attempt.flow.fail(unexpectedFailure('result-poll', error));
      })),
    ));
  }

  #startRestoredResult(result: ResolvedAuthResultMessage): void {
    const intent: BrowserAuthLoginIntent = result.surface === 'settings'
      ? 'settings'
      : 'prompt';
    const configuredSurface = this.#surface;
    const meta: FlowMeta = {
      intent,
      plan: cookiePlanForRestoredResult(result.surface),
      protocolSurface: result.surface,
      returnTo: this.#ports.navigation.currentReturnTo(),
      surface: result.surface === 'embed'
        ? configuredSurface
        : 'wiki-top-level',
    };
    const flow = this.#beginFlow(meta, 'waiting-result');
    flow.setDeadline(this.#ports.clock.now() + AUTH_PREFLIGHT_TIMEOUT_MS, {
      kind: 'retryable', stage: 'session-confirmation', reason: 'deadline-exceeded',
    });
    void this.#finishAuthResult(flow, meta, result);
  }

  #completeUserCancelled(
    flow: AuthFlowHandle<BrowserAuthLoginResult>,
    intent: BrowserAuthLoginIntent,
  ): void {
    flow.complete({
      kind: 'user-cancelled',
      intent,
      presentation: presentUserCancelled(),
    }, 'cancelled');
  }

  #adoptPrimarySession(
    options: Readonly<{ requireFreshResponse?: boolean; signal?: AbortSignal }> = {},
  ): Promise<PrimarySessionAdoption> {
    if (options.signal?.aborted) return Promise.resolve({
      fallbackSynchronized: false,
      sessionReady: false,
    });
    if (this.#primarySessionAdoption) {
      // OAuth may replace the primary Cookie while an older fallback sync is
      // pending. Confirm only after that write completes, then read/sync anew.
      return options.requireFreshResponse
        ? runPromise(awaitPort(this.#primarySessionAdoption).pipe(
            Effect.andThen(() => portStep(() => this.#adoptPrimarySession({
              requireFreshResponse: true,
              signal: options.signal,
            }))),
          ))
        : this.#primarySessionAdoption;
    }
    const controller = new AbortController();
    const abort = () => controller.abort();
    options.signal?.addEventListener('abort', abort, { once: true });
    this.#primarySessionAdoptionController = controller;
    let settled = false;
    const adoption: Promise<PrimarySessionAdoption> = runPromise(Effect.gen({ self: this }, function* () {
      const visibleSession = yield* portStep(() => this.#ports.http.readSession(controller.signal));
      if (controller.signal.aborted) {
        return { fallbackSynchronized: false, sessionReady: false };
      }
      if (visibleSession.kind === 'failure') return {
        fallbackSynchronized: false,
        sessionReady: false,
        failure: visibleSession.failure,
      };
      if (!visibleSession.value.authenticated) return {
        fallbackSynchronized: false,
        sessionReady: false,
        failure: sessionFailure({ kind: 'unauthenticated', reason: visibleSession.value.reason }),
      };
      const synchronized = yield* portStep(() => this.#ports.http.synchronizeEmbedFallback(
        controller.signal,
      ));
      if (controller.signal.aborted) return { fallbackSynchronized: false, sessionReady: false };
      if (synchronized.kind === 'failure') return {
        fallbackSynchronized: false,
        sessionReady: false,
        failure: synchronized.failure,
      };
      const session = yield* portStep(() => this.#reloadSession({
        signal: controller.signal,
        requireFreshResponse: true,
      }));
      if (controller.signal.aborted) return { fallbackSynchronized: true, sessionReady: false };
      if (session.kind !== 'authenticated') return {
        fallbackSynchronized: true,
        sessionReady: false,
        failure: sessionFailure(session),
      };
      return {
        fallbackSynchronized: true,
        sessionReady: true,
        session: session.session,
      };
    }).pipe(
      failWithRecordedDefects,
      Effect.catch((error) => Effect.sync((): PrimarySessionAdoption => ({
        fallbackSynchronized: false,
        sessionReady: false,
        failure: unexpectedFailure('session-confirmation', error),
      }))),
      // The read can fail synchronously, before `adoption` exists, so this
      // matches the run by its controller and records that it settled.
      Effect.ensuring(Effect.sync(() => {
        settled = true;
        options.signal?.removeEventListener('abort', abort);
        if (this.#primarySessionAdoptionController === controller) {
          this.#primarySessionAdoption = undefined;
          this.#primarySessionAdoptionController = undefined;
        }
      })),
    ));
    if (!settled) this.#primarySessionAdoption = adoption;
    return adoption;
  }

  #reloadAmbientSession(): void {
    this.#invalidateSessionRequest();
    const controller = new AbortController();
    this.#ambientSessionController = controller;
    const request = this.#loadSession({ force: true, signal: controller.signal });
    fork(awaitPort(request).pipe(Effect.ensuring(Effect.sync(() => {
      if (this.#ambientSessionController === controller) this.#ambientSessionController = undefined;
    }))), { runner: this.#runner });
  }

  #discoverStorageAccess(): void {
    const lifetime = this.#sessionLifetime.signal;
    fork(portStep(() => this.#ports.storageAccess.query()).pipe(
      Effect.andThen((granted) => Effect.gen({ self: this }, function* () {
        if (lifetime.aborted || !this.#started || !this.#isEmbeddedSurface() || !granted) return;
        // Nobody waits for this adoption, so its failure is reported here.
        const { failure } = yield* portStep(() => this.#adoptPrimarySession());
        if (failure) this.#notifyFailure(failure);
      })),
      Effect.catch((error) => Effect.sync(() => {
        // The port resolves false when the browser refuses access, so a
        // rejection is a defect; discovery stays best-effort for the page.
        reportDefect(new Error('Browser Auth Storage Access discovery failed', { cause: error }));
      })),
    ), { runner: this.#runner });
  }

  #isEmbeddedSurface(): boolean {
    return isEmbeddedAuthSurface(this.#surface);
  }

  #resolveReturnTo(surface: AuthSurface, requested: string | undefined): string | null {
    const returnTo = requested ?? this.#ports.navigation.currentReturnTo();
    return surface === 'workshop-top-level' || surface === 'workshop-tavern-iframe'
      ? normalizeWorkshopAuthReturnTo(returnTo)
      : normalizeAuthReturnTo(returnTo);
  }

  #loadSession(options: SessionLoadOptions = {}): Promise<SessionLoadOutcome> {
    const {
      force = false,
      signal = this.#sessionLifetime.signal,
      requireFreshResponse = false,
    } = options;
    if (signal.aborted) return Promise.resolve({ kind: 'superseded' });
    if (!force && this.#session) {
      return Promise.resolve({ kind: 'authenticated', session: this.#session });
    }
    if (!requireFreshResponse && this.#loadPromise) return this.#loadPromise;
    const generation = this.#sessionRequestGeneration;
    const previousStatus = this.#snapshot.status;
    const loadingOwner = {};
    this.#sessionLoadingOwner = loadingOwner;
    this.#setSessionStatus('loading');
    const reading = this.#ports.http.readSession(signal);
    const load: Effect.Effect<SessionLoadOutcome, unknown> = Effect.gen({ self: this }, function* () {
      const result = yield* awaitPort(reading);
      if (signal.aborted) return { kind: 'superseded' };
      if (generation !== this.#sessionRequestGeneration) {
        if (!requireFreshResponse) {
          return this.#session
            ? { kind: 'authenticated', session: this.#session }
            : { kind: 'superseded' };
        }
        return yield* portStep(() => this.#supersededConfirmation(
          result.kind === 'success' && result.value.authenticated ? result.value : undefined,
        ));
      }
      if (result.kind === 'failure') {
        const failure = this.#withKnownSession(result.failure);
        this.#retrySessionWhenVisible = !this.#session && failure.kind === 'retryable';
        this.#notifyFailure(failure);
        this.#setSessionStatus('error');
        return { kind: 'failure', failure };
      }
      const confirmed = result.value;
      if (confirmed.authenticated) {
        if (!(yield* portStep(() => this.#applySession(confirmed, generation, signal)))) {
          if (signal.aborted) return { kind: 'superseded' };
          return requireFreshResponse ? (yield* portStep(() => this.#supersededConfirmation(confirmed))) : { kind: 'superseded' };
        }
        return { kind: 'authenticated', session: confirmed };
      }
      if (!(yield* portStep(() => this.#applySession(result.value, generation, signal)))) return { kind: 'superseded' };
      return { kind: 'unauthenticated', reason: confirmed.reason };
    });
    const request: Promise<SessionLoadOutcome> = runPromise(load.pipe(
      failWithRecordedDefects,
      Effect.catch((error) => {
        if (!signal.aborted && !isAbortError(error)) return Effect.fail(error);
        return Effect.sync((): SessionLoadOutcome => {
          restoreAbortedLoad();
          return { kind: 'superseded' };
        });
      }),
      // The read above always suspends, so this runs after `request` is assigned.
      Effect.ensuring(Effect.sync(() => {
        signal.removeEventListener('abort', restoreAbortedLoad);
        if (this.#loadPromise === request) this.#loadPromise = undefined;
        if (this.#sessionLoadingOwner === loadingOwner) this.#sessionLoadingOwner = undefined;
      })),
    ));
    const restoreAbortedLoad = () => {
      if (this.#loadPromise === request) this.#loadPromise = undefined;
      if (
        generation === this.#sessionRequestGeneration
        && this.#sessionLoadingOwner === loadingOwner
        && this.#snapshot.status === 'loading'
      ) {
        this.#setSessionStatus(this.#session ? 'authenticated'
          : previousStatus === 'unauthenticated' ? 'unauthenticated' : 'error');
      }
    };
    if (!requireFreshResponse) this.#loadPromise = request;
    signal.addEventListener('abort', restoreAbortedLoad, { once: true });
    return request;
  }

  /** Adds the sign-in state this page last confirmed to a failed read's diagnostics. */
  #withKnownSession(failure: AuthAdapterFailure): AuthAdapterFailure {
    if (failure.diagnostics === undefined) return failure;
    // Every confirmed answer counts one revision; before the first, nothing is known.
    const sessionBefore: AuthKnownSession = this.#snapshot.sessionRevision === 0 ? 'unknown'
      : this.#session === undefined ? 'anonymous' : 'authenticated';
    return { ...failure, diagnostics: { ...failure.diagnostics, sessionBefore } };
  }

  /**
   * A newer read replaced a fresh confirmation. Accept it only when that read
   * settled on the same session, so another account or session still fails.
   */
  #supersededConfirmation(
    confirmed: AuthenticatedSession | undefined,
  ): Promise<SessionLoadOutcome> {
    return runPromise(Effect.gen({ self: this }, function* () {
      if (!confirmed) return { kind: 'superseded' };
      // Only the newer read's settlement matters here; its own caller receives and handles its rejection.
      yield* awaitPort(this.#loadPromise).pipe(Effect.ignore);
      return this.#session?.sessionKey === confirmed.sessionKey
        ? { kind: 'authenticated', session: this.#session }
        : { kind: 'superseded' };
    }));
  }

  #reloadSession(
    options: Omit<SessionLoadOptions, 'force'> = {},
  ): Promise<SessionLoadOutcome> {
    this.#invalidateSessionRequest();
    return this.#loadSession({ ...options, force: true });
  }

  #invalidateSessionRequest(): void {
    this.#ambientSessionController?.abort(new DOMException('Session refresh replaced', 'AbortError'));
    this.#ambientSessionController = undefined;
    this.#sessionRequestGeneration += 1;
    this.#loadPromise = undefined;
  }

  #applySession(
    response: AuthSessionResponse,
    generation = this.#sessionRequestGeneration,
    signal?: AbortSignal,
  ): Promise<boolean> {
    return runPromise(Effect.gen({ self: this }, function* () {
      if (response.authenticated) {
        const persistent = yield* portStep(() => this.#refreshPersistentDpopState());
        if (signal?.aborted || generation !== this.#sessionRequestGeneration) return false;
        if ('kind' in persistent) {
          this.#dropDpopMemory();
        } else if (persistent.credential) {
          const cleared = yield* portStep(() => this.#ports.dpopStorage.clear(persistent.generation));
          // Storage settled whether or not this read is still current. Memory that
          // already left this generation holds something newer than the result.
          if (this.#persistentDpopState?.generation === persistent.generation) {
            if (cleared.kind === 'failure') {
              // The grant stays on this device although the Cookie session replaced it.
              this.#notifyFailure(storageFailure(cleared));
              this.#rejectPersistentDpopGeneration(persistent.generation);
            } else {
              this.#adoptPersistentDpopState(cleared.state);
            }
          }
          if (cleared.kind === 'committed') this.#ports.sessionBroadcast.broadcast();
        }
      }
      if (signal?.aborted || generation !== this.#sessionRequestGeneration) return false;
      this.#commitSession(response);
      return true;
    }));
  }

  #commitSession(response: AuthSessionResponse): void {
    this.#retrySessionWhenVisible = false;
    this.#session = response.authenticated ? response : undefined;
    if (response.authenticated) this.#consumerCredentials.clear();
    this.#snapshot = {
      status: response.authenticated ? 'authenticated' : 'unauthenticated',
      ...(response.authenticated ? { session: response } : {}),
      sessionRevision: this.#snapshot.sessionRevision + 1,
      consumerAuthorizations: this.#currentConsumerAuthorizations(),
      flow: this.#snapshot.flow,
    };
    for (const listener of this.#sessionListeners) listener(this.#session);
    this.#emitSnapshot();
  }

  #setSessionStatus(status: BrowserAuthSnapshot['status']): void {
    this.#snapshot = {
      ...this.#snapshot,
      status,
      ...(this.#session ? { session: this.#session } : {}),
    };
    this.#emitSnapshot();
  }

  #setFlow(flow: BrowserAuthSnapshot['flow']): void {
    this.#snapshot = {
      ...this.#snapshot,
      flow,
    };
    this.#emitSnapshot();
  }

  #publicSessionResult(outcome: SessionLoadOutcome): BrowserAuthSessionResult {
    if (outcome.kind !== 'failure') return outcome;
    return {
      kind: 'failure',
      failure: outcome.failure,
      presentation: presentAuthFailure(
        outcome.failure,
        this.#presentationContext(),
      ),
    };
  }

  #publicConsumerResult(outcome: SessionLoadOutcome): BrowserAuthConsumerResult {
    if (outcome.kind === 'authenticated') return { kind: 'authorized' };
    return outcome.kind === 'failure' ? this.#consumerFailure(outcome.failure) : outcome;
  }

  #hasValidCookieSession(): boolean {
    if (!this.#session) return false;
    const expiresAt = Date.parse(this.#session.expiresAt);
    if (Number.isFinite(expiresAt) && expiresAt > this.#ports.clock.now()) return true;
    this.#invalidateSessionRequest();
    void this.#applySession({ authenticated: false, reason: 'session-invalid' });
    return false;
  }

  #validConsumerCredential(
    consumerPolicyId: ConsumerPolicyId,
  ): DpopAccessCredential | undefined {
    const credential = this.#consumerCredentials.get(consumerPolicyId);
    if (!credential) return undefined;
    if (
      credential.generation === this.#persistentDpopState?.generation
      && credential.expiresAt > this.#ports.clock.now()
    ) {
      return credential;
    }
    this.#removeConsumerCredential(consumerPolicyId);
    return undefined;
  }

  #removeConsumerCredential(consumerPolicyId: ConsumerPolicyId): void {
    this.#consumerCredentials.delete(consumerPolicyId);
  }

  #clearConsumerCredentials(): void {
    this.#consumerCredentials.clear();
  }

  #currentConsumerAuthorizations(): readonly BrowserConsumerAuthorization[] {
    const state = this.#persistentDpopState;
    const metadata = this.#persistentDpopMetadata;
    if (
      !state?.credential
      || !metadata
      || metadata.expiresAt * 1_000 <= this.#ports.clock.now()
    ) return Object.freeze([]);
    return Object.freeze(metadata.consumerPolicyIds.map((consumerPolicyId) => (
      Object.freeze({
        consumerPolicyId,
        authorizationId: state.generation,
        expiresAt: new Date(metadata.expiresAt * 1_000).toISOString(),
      })
    )));
  }

  #syncConsumerAuthorizations(): void {
    const authorizations = this.#currentConsumerAuthorizations();
    const previous = this.#snapshot.consumerAuthorizations;
    if (previous.length === authorizations.length && authorizations.every((next, index) => {
      const current = previous[index];
      return current?.consumerPolicyId === next.consumerPolicyId
        && current.authorizationId === next.authorizationId
        && current.expiresAt === next.expiresAt;
    })) return;
    this.#snapshot = {
      ...this.#snapshot,
      consumerAuthorizations: authorizations,
    };
    this.#emitSnapshot();
  }

  #refreshPersistentDpopState(): Promise<
    AuthDpopPersistentState | AuthAdapterFailure
  > {
    if (this.#persistentDpopRead) return this.#persistentDpopRead;
    const reading = this.#ports.dpopStorage.read();
    const read = awaitPort(reading).pipe(Effect.map((result) => {
      if (result.kind === 'failure') {
        const failure = storageFailure(result);
        // Every page reads the store, and one a browser refuses is ordinary: the login or
        // logout that needs it reports it. A bug is reported here.
        if (readFailureKind(result.cause) === 'defect') this.#notifyFailure(failure);
        return failure;
      }
      // Logout can discard this read while its IndexedDB transaction finishes.
      // Only the current read may publish credentials back into shared state.
      if (this.#persistentDpopRead !== request) {
        return this.#persistentDpopState ?? storageFailure();
      }
      return this.#adoptPersistentDpopState(result.state);
    }));
    const request: Promise<AuthDpopPersistentState | AuthAdapterFailure> = runPromise(read.pipe(
      failWithRecordedDefects,
      // The port answers every storage failure, so anything raised here is a bug. The caller
      // still gets an answer: it goes on without the credential.
      Effect.catch((error) => Effect.sync((): AuthAdapterFailure => {
        const failure = unexpectedFailure('credential-storage', error);
        this.#notifyFailure(failure);
        return failure;
      })),
      // The read above always suspends, so this runs after `request` is assigned.
      Effect.ensuring(Effect.sync(() => {
        if (this.#persistentDpopRead === request) this.#persistentDpopRead = undefined;
      })),
    ));
    this.#persistentDpopRead = request;
    return request;
  }

  #adoptPersistentDpopState(
    state: AuthDpopPersistentState,
  ): AuthDpopPersistentState {
    // A pending read may have fetched its record before this state was stored.
    this.#persistentDpopRead = undefined;
    if (
      this.#rejectedPersistentDpopGeneration
      && state.generation !== this.#rejectedPersistentDpopGeneration
    ) {
      this.#rejectedPersistentDpopGeneration = undefined;
    }
    const adopted = (
      state.generation === this.#rejectedPersistentDpopGeneration
      && state.credential
    )
      ? Object.freeze({ ...state, credential: null })
      : state;
    const changed = adopted.generation !== this.#persistentDpopState?.generation;
    if (changed) {
      this.#consumerCredentials.clear();
      this.#consumerExchangePromises.clear();
    }
    this.#persistentDpopState = adopted;
    this.#persistentDpopMetadata = adopted.credential
      ? decodeDpopGrantMetadata(adopted.credential.grant)
        ?? undefined
      : undefined;
    // Time can expire a grant without a storage mutation or a new generation.
    this.#syncConsumerAuthorizations();
    return adopted;
  }

  #rejectPersistentDpopGeneration(generation: string): void {
    this.#rejectedPersistentDpopGeneration = generation;
    this.#dropDpopMemory();
  }

  #dropDpopMemory(): void {
    const hadState = this.#persistentDpopState !== undefined
      || this.#consumerCredentials.size > 0;
    this.#persistentDpopRead = undefined;
    this.#persistentDpopState = undefined;
    this.#persistentDpopMetadata = undefined;
    this.#consumerCredentials.clear();
    this.#consumerExchangePromises.clear();
    if (hadState) this.#syncConsumerAuthorizations();
  }

  #persistentConsumerAuthorization(
    consumerPolicyId: ConsumerPolicyId,
  ): BrowserConsumerAuthorization | undefined {
    return this.#currentConsumerAuthorizations()
      .find((authorization) => authorization.consumerPolicyId === consumerPolicyId);
  }

  #tokenExchangeErrorResponse(
    error: Parameters<typeof encodeDpopTokenExchangeError>[0]['error'],
    retryAfterSeconds?: number,
  ): Response {
    const headers = new Headers({
      'Cache-Control': 'no-store',
      Pragma: 'no-cache',
    });
    if (retryAfterSeconds !== undefined) {
      headers.set('Retry-After', String(retryAfterSeconds));
    }
    return Response.json(encodeDpopTokenExchangeError({ error }), {
      status: DPOP_TOKEN_EXCHANGE_ERROR_STATUS[error],
      headers,
    });
  }

  #exchangeDpopAccessToken(
    consumerPolicyId: ConsumerPolicyId,
  ): Promise<DpopExchangeOutcome> {
    const cached = this.#validConsumerCredential(consumerPolicyId);
    if (cached) return Promise.resolve({ kind: 'success', credential: cached });
    const active = this.#consumerExchangePromises.get(consumerPolicyId);
    if (active) return active;
    const exchange: Promise<DpopExchangeOutcome> = runPromise(awaitPort(
      this.#runDpopAccessTokenExchange(consumerPolicyId),
    ).pipe(
      // Awaiting the exchange always suspends, so this runs after `exchange` is assigned.
      Effect.ensuring(Effect.sync(() => {
        if (this.#consumerExchangePromises.get(consumerPolicyId) === exchange) {
          this.#consumerExchangePromises.delete(consumerPolicyId);
        }
      })),
    ));
    this.#consumerExchangePromises.set(consumerPolicyId, exchange);
    return exchange;
  }

  #runDpopAccessTokenExchange(
    consumerPolicyId: ConsumerPolicyId,
  ): Promise<DpopExchangeOutcome> {
    return runPromise(Effect.gen({ self: this }, function* () {
      const signal = this.#sessionLifetime.signal;
      signal.throwIfAborted();
      const persistent = yield* portStep(() => this.#refreshPersistentDpopState());
      signal.throwIfAborted();
      if ('kind' in persistent) {
        return {
          kind: 'response',
          response: this.#tokenExchangeErrorResponse('service-unavailable'),
        };
      }
      const metadata = this.#persistentDpopMetadata;
      if (!persistent.credential || !metadata) {
        return {
          kind: 'response',
          response: this.#tokenExchangeErrorResponse('reauth-required'),
        };
      }
      if (!metadata.consumerPolicyIds.includes(consumerPolicyId)) {
        return {
          kind: 'response',
          response: this.#tokenExchangeErrorResponse('consumer-not-authorized'),
        };
      }
      const generation = persistent.generation;
      const key: AuthDpopKeyHandle = Object.freeze('privateKeySeed' in persistent.credential
        ? {
            privateKeySeed: persistent.credential.privateKeySeed,
            publicJwk: persistent.credential.publicJwk,
          }
        : {
            privateKey: persistent.credential.privateKey,
            publicJwk: persistent.credential.publicJwk,
          });
      const exchangeUrl = new URL(
        '/api/auth/dpop/token',
        this.#ports.navigation.currentOrigin(),
      ).toString();

      for (let proofAttempt = 0; proofAttempt < 2; proofAttempt += 1) {
        const proof = yield* portStep(() => this.#ports.dpop.createProof(key, {
          method: 'POST',
          url: exchangeUrl,
        }));
        signal.throwIfAborted();
        if (proof.kind === 'failure') {
          this.#notifyFailure(proof.failure);
          return {
            kind: 'response',
            response: this.#tokenExchangeErrorResponse('service-unavailable'),
          };
        }
        const { grant } = persistent.credential;
        const exchanged = yield* portStep(() => this.#ports.http.exchangeDpopToken({
          grant,
          consumerPolicyId,
        }, proof.value, signal));
        signal.throwIfAborted();
        const latest = yield* portStep(() => this.#refreshPersistentDpopState());
        signal.throwIfAborted();
        if ('kind' in latest || latest.generation !== generation) {
          return { kind: 'response', response: new Response(null, { status: 409 }) };
        }
        if (exchanged.kind === 'success') {
          const expiresAt = Date.parse(exchanged.value.expiresAt);
          const now = this.#ports.clock.now();
          if (
            exchanged.value.consumerPolicyId !== consumerPolicyId
            || !Number.isFinite(expiresAt)
            || expiresAt <= now
            || expiresAt > now + DPOP_ACCESS_TOKEN_TTL_MS + CLIENT_CLOCK_SKEW_TOLERANCE_MS
          ) {
            return {
              kind: 'response',
              response: this.#tokenExchangeErrorResponse('service-unavailable'),
            };
          }
          const credential = Object.freeze({
            accessToken: exchanged.value.accessToken,
            expiresAt: Math.min(expiresAt, now + DPOP_ACCESS_TOKEN_TTL_MS),
            generation,
            key,
          }) satisfies DpopAccessCredential;
          this.#consumerCredentials.set(consumerPolicyId, credential);
          return { kind: 'success', credential };
        }
        if (
          exchanged.kind === 'error'
          && exchanged.error === 'invalid-dpop-proof'
          && proofAttempt === 0
        ) {
          continue;
        }
        if (
          exchanged.kind === 'error'
          && exchanged.error === 'reauth-required'
        ) {
          const cleared = yield* portStep(() => this.#ports.dpopStorage.clear(generation));
          signal.throwIfAborted();
          if (cleared.kind === 'failure') {
            this.#notifyFailure(storageFailure(cleared));
            this.#rejectPersistentDpopGeneration(generation);
            return {
              kind: 'response',
              response: this.#tokenExchangeErrorResponse('service-unavailable'),
            };
          }
          this.#adoptPersistentDpopState(cleared.state);
          if (cleared.kind === 'committed') this.#ports.sessionBroadcast.broadcast();
          if (cleared.kind === 'superseded') {
            return { kind: 'response', response: new Response(null, { status: 409 }) };
          }
        }
        if (exchanged.kind === 'error') {
          if (exchanged.error === 'service-unavailable') {
            this.#notifyFailure({
              kind: 'retryable', stage: 'grant-exchange', reason: 'server-unavailable',
              diagnostics: exchanged.diagnostics,
            });
          }
          return {
            kind: 'response',
            response: this.#tokenExchangeErrorResponse(
              exchanged.error,
              exchanged.retryAfterSeconds,
            ),
          };
        }
        this.#notifyFailure(exchanged.failure);
        return {
          kind: 'response',
          response: this.#tokenExchangeErrorResponse('service-unavailable'),
        };
      }
      return {
        kind: 'response',
        response: this.#tokenExchangeErrorResponse('invalid-dpop-proof'),
      };
    }));
  }

  #sendDpopConsumerRequest(
    credential: DpopAccessCredential,
    url: URL,
    init: RequestInit,
  ): Promise<Response> {
    return runPromise(Effect.gen({ self: this }, function* () {
      if (credential.generation !== this.#persistentDpopState?.generation) {
        return new Response(null, { status: 409 });
      }
      const proof = yield* portStep(() => this.#ports.dpop.createProof(credential.key, {
        accessToken: credential.accessToken,
        method: init.method ?? 'GET',
        url: url.toString(),
      }));
      if (proof.kind === 'failure') {
        this.#notifyFailure(proof.failure);
        return new Response(null, { status: 503 });
      }
      if (credential.generation !== this.#persistentDpopState?.generation) {
        return new Response(null, { status: 409 });
      }
      const headers = new Headers(init.headers);
      headers.set('Authorization', `DPoP ${credential.accessToken}`);
      headers.set('DPoP', proof.value);
      return yield* portStep(() => this.#ports.dpop.request(url.toString(), {
        ...init,
        credentials: 'omit',
        redirect: 'error',
        headers,
      }));
    }));
  }

  #presentationContext(): Parameters<typeof presentAuthFailure>[1] {
    return {
      surface: this.#surface,
      navigation: null,
      session: this.#isEmbeddedSurface()
        ? 'embed-cookie'
        : 'primary-cookie',
    };
  }

  #emitSnapshot(): void {
    for (const listener of this.#listeners) listener();
  }

  #notifyFailure(failure: AuthAdapterFailure): void {
    if (!failure.diagnostics || this.#notifiedFailures.has(failure)) return;
    this.#notifiedFailures.add(failure);
    try {
      this.#onFailure?.(failure);
    } catch (error) {
      // Diagnostics must not change auth state or its public failure response,
      // so a reporter that throws goes to the page's uncaught-error handler.
      if (this.#reporterDefectReported) return;
      this.#reporterDefectReported = true;
      reportDefect(new Error('Browser Auth failure reporter threw', { cause: error }));
    }
  }

  #emitLoginResult(result: BrowserAuthLoginResult): void {
    if (result.kind === 'failure') this.#notifyFailure(result.failure);
    for (const listener of this.#loginResultListeners) listener(result);
  }
}

export function createBrowserAuthFacade(
  options: BrowserAuthFacadeOptions,
): BrowserAuthFacade {
  return new DefaultBrowserAuthFacade(options);
}
