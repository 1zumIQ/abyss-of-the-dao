import {
  AUTH_POPUP_MESSAGE_TYPE,
  DAOYUAN_WIKI_LEGAL_VERSION,
  decodeBoundDpopAttempt,
  encodeDpopTokenExchangeError,
  encodeBoundDpopAttempt,
  isDpopConsumerRequest,
  normalizeAuthReturnTo,
  resolveAuthResultMessage,
  type AuthSessionResponse,
  type BoundDpopAttempt,
  type BoundDpopAttemptEnvelope,
  type ConsumerPolicyId,
  type AuthSurface as ProtocolAuthSurface,
  type ResolvedAuthResultMessage,
} from '@daoyuan/auth/contracts';
import { AuthFlowCoordinator, type AuthFlowHandle } from './coordinator';
import { createDefaultBrowserAuthPorts } from './default-adapters';
import {
  decodeDpopGrantMetadata,
  type DpopGrantMetadata,
} from './dpop-persistence';
import { presentAuthFailure, presentUserCancelled } from './failure-presenter';
import { selectAuthPlan } from './policy';
import type {
  AuthHttpResult,
  AuthDpopPersistentCredential,
  AuthDpopPersistentState,
  AuthDpopKeyHandle,
  AuthPopupHandle,
  BrowserAuthPorts,
  StorageAccessResult,
} from './ports';
import type {
  AuthAdapterFailure,
  AuthFailureStage,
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
const EXTERNAL_AUTH_ATTEMPT_MAX_TTL_MS = 6 * 60 * 1_000;
const AUTH_PREFLIGHT_TIMEOUT_MS = 10 * 1_000;

type UnauthenticatedReason = Extract<
  AuthSessionResponse,
  { authenticated: false }
>['reason'];

type SessionLoadOutcome =
  | Readonly<{ kind: 'authenticated'; session: AuthenticatedSession }>
  | Readonly<{ kind: 'unauthenticated'; reason: UnauthenticatedReason }>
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
  primarySessionProbe?: Promise<PrimarySessionAdoption>;
  requestId: string;
  reserved: boolean;
  resultAccepted: boolean;
  storageAccess?: Promise<StorageAccessResult>;
};

type ExternalAttempt = {
  kind: 'external';
  flow: AuthFlowHandle<BrowserAuthLoginResult>;
  meta: FlowMeta;
  resultAccepted: boolean;
};

type BrowserAttempt = PopupAttempt | ExternalAttempt;

type PreparedEmbedConsumerLogin = Readonly<{
  consumerPolicyId: ConsumerPolicyId;
  meta: FlowMeta;
  reason: UnauthenticatedReason;
}>;

type ConsumerLoginPreparation = Readonly<{
  consumerPolicyId: ConsumerPolicyId;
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
}>;

export type BrowserAuthLoginOptions = Readonly<{
  returnTo?: string;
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
  startConsumerLogin(
    consumerPolicyId: ConsumerPolicyId,
    options?: BrowserAuthLoginOptions,
  ): void;
  fetchConsumer(
    consumerPolicyId: ConsumerPolicyId,
    input: string | URL,
    init?: RequestInit,
  ): Promise<Response>;
  cancelLogin(): void;
  openTopLevelWorkshop(returnTo: string): boolean;
  expireSession(): void;
  logout(): Promise<BrowserAuthLogoutResult>;
}>;

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function unexpectedFailure(
  stage: AuthFailureStage,
): AuthAdapterFailure {
  return {
    kind: 'terminal',
    stage,
    reason: 'unexpected-http-status',
    status: 0,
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

function protocolSurfaceFor(
  surface: AuthSurface,
  intent: BrowserAuthLoginIntent,
): ProtocolAuthSurface {
  switch (surface) {
    case 'wiki-iframe':
    case 'tauri-wiki-iframe':
    case 'workshop-tavern-iframe':
      return 'embed';
    case 'wiki-top-level':
    case 'workshop-top-level':
      return intent;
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

function sameBoundDpopAttempt(
  envelope: BoundDpopAttemptEnvelope,
  expected: BoundDpopAttempt,
): boolean {
  const decoded = decodeBoundDpopAttempt(envelope);
  return decoded !== null
    && decoded.attemptId === expected.attemptId
    && decoded.consumerPolicyId === expected.consumerPolicyId
    && decoded.jkt === expected.jkt
    && decoded.legalVersion === expected.legalVersion;
}

function validFutureDeadline(
  value: string,
  now: number,
  maxTtlMs = EXTERNAL_AUTH_ATTEMPT_MAX_TTL_MS,
): number | null {
  const deadline = Date.parse(value);
  return Number.isFinite(deadline)
    && deadline > now
    && deadline <= now + maxTtlMs
    ? deadline
    : null;
}

function exactDpopStartUrl(
  value: string,
  origin: string,
  attemptId: string,
): boolean {
  try {
    const url = new URL(value);
    return url.origin === origin
      && url.username === ''
      && url.password === ''
      && url.pathname === '/api/auth/discord/start'
      && url.searchParams.size === 2
      && url.searchParams.get('mode') === 'dpop'
      && url.searchParams.get('attemptId') === attemptId
      && url.hash === '';
  } catch {
    return false;
  }
}

class DefaultBrowserAuthFacade implements BrowserAuthFacade {
  readonly #ports: BrowserAuthPorts;
  readonly #adoptGrantedStorageAccessOnStart: boolean;
  #surface: AuthSurface;
  readonly #listeners = new Set<() => void>();
  readonly #sessionListeners = new Set<
    (session: AuthenticatedSession | undefined) => void
  >();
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
  #primarySessionAdoption: Promise<PrimarySessionAdoption> | undefined;
  #primarySessionAdoptionController: AbortController | undefined;
  #consumerLoginPreparationGeneration = 0;
  #consumerLoginPreparation: ConsumerLoginPreparation | undefined;
  #preparedEmbedConsumerLogin: PreparedEmbedConsumerLogin | undefined;
  #attempt: BrowserAttempt | undefined;
  #started = false;
  #restoreTimer: unknown;
  #stopSubscriptions: Array<() => void> = [];
  #logoutController: AbortController | undefined;

  constructor(options: BrowserAuthFacadeOptions) {
    this.#ports = options.ports ?? createDefaultBrowserAuthPorts({
      sessionFallbackPath: options.sessionFallbackPath,
    });
    this.#adoptGrantedStorageAccessOnStart =
      options.adoptGrantedStorageAccessOnStart ?? true;
    this.#surface = options.surface;
    this.#coordinator = new AuthFlowCoordinator({
      clock: this.#ports.clock,
      onState: (generation, phase) => {
        this.#setFlow({ generation, phase });
      },
      onTerminal: (generation, terminal) => {
        const meta = this.#flowMeta.get(generation);
        const attempt = this.#attempt?.flow.generation === generation
          ? this.#attempt
          : undefined;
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
        if (
          attempt?.kind === 'popup'
          && attempt.reserved
          && terminal.kind === 'failed'
          && terminal.failure.reason !== 'deadline-exceeded'
        ) {
          if (attempt.popup) this.#ports.navigation.closePopup(attempt.popup);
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
    this.#started = true;
    this.#stopSubscriptions = [
      this.#ports.navigation.subscribeWindowMessages((message) => {
        const attempt = this.#attempt;
        if (
          !attempt
          || attempt.kind !== 'popup'
          || attempt.resultAccepted
          || !attempt.flow.isActive()
          || !attempt.popup
          || message.origin !== this.#ports.navigation.currentOrigin()
          || !this.#ports.navigation.isPopupSource(attempt.popup, message.source)
        ) return;
        const result = resolveAuthResultMessage(message.data, attempt.meta.protocolSurface);
        if (result) this.#acceptAuthResult(attempt, result);
      }),
      this.#ports.navigation.subscribeResultChannel((message) => {
        const attempt = this.#attempt;
        if (
          !attempt
          || attempt.kind !== 'popup'
          || attempt.resultAccepted
          || !attempt.flow.isActive()
          || message.requestId !== attempt.requestId
        ) return;
        const result = resolveAuthResultMessage(
          message.message,
          attempt.meta.protocolSurface,
        );
        if (result) this.#acceptAuthResult(attempt, result);
      }),
      this.#ports.sessionBroadcast.subscribe(() => {
        void this.#reloadSession();
        void this.#refreshPersistentDpopState();
      }),
      this.#ports.externalBrowser.subscribeCapability(() => undefined),
      this.#ports.lifecycle.subscribeVisible(() => {
        if (this.#ports.lifecycle.isVisible()) {
          void this.#refreshPersistentDpopState();
        }
        if (
          this.#isEmbeddedSurface()
          && this.#ports.lifecycle.isVisible()
          && this.#session
        ) {
          void this.#reloadVisibleSession();
        }
      }),
    ];

    void this.#refreshPersistentDpopState();

    if (this.#adoptGrantedStorageAccessOnStart && this.#isEmbeddedSurface()) {
      this.#discoverStorageAccess();
    }

    const restored = this.#ports.navigation.readStoredRedirectResult();
    if (restored) {
      this.#restoreTimer = this.#ports.clock.setTimeout(() => {
        this.#restoreTimer = undefined;
        if (!this.#started) return;
        this.#startRestoredResult(restored);
      }, 0);
    }
  }

  stop(): void {
    if (!this.#started) return;
    this.#started = false;
    if (this.#restoreTimer !== undefined) {
      this.#ports.clock.clearTimeout(this.#restoreTimer);
      this.#restoreTimer = undefined;
    }
    for (const unsubscribe of this.#stopSubscriptions.splice(0)) unsubscribe();
    this.#invalidateConsumerLoginPreparation();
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
    this.#invalidateConsumerLoginPreparation();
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

  async loadSession(
    options: Readonly<{ force?: boolean }> = {},
  ): Promise<BrowserAuthSessionResult> {
    const outcome = options.force
      ? await this.#reloadSession()
      : await this.#loadSession();
    return this.#publicSessionResult(outcome);
  }

  async requireSession(): Promise<BrowserAuthSessionResult> {
    if (this.#session) return { kind: 'authenticated', session: this.#session };
    return this.#publicSessionResult(await this.#loadSession());
  }

  async requireConsumer(
    consumerPolicyId: ConsumerPolicyId,
  ): Promise<BrowserAuthConsumerResult> {
    if (this.#hasValidCookieSession()) {
      return {
        kind: 'authorized',
        context: {
          kind: 'cookie-session',
          transport: this.#isEmbeddedSurface() ? 'embed-cookie' : 'primary-cookie',
          authorizationClass: 'full-session',
        },
      };
    }
    const prepared = this.#preparedEmbedConsumerLogin;
    if (prepared && this.#matchesPreparedEmbedConsumer(prepared, consumerPolicyId)) {
      return { kind: 'unauthenticated', reason: prepared.reason };
    }

    if (
      this.#surface !== 'wiki-iframe'
      || this.#ports.externalBrowser.currentCapability() !== null
    ) {
      return this.#resolveConsumerRequirement(consumerPolicyId);
    }

    const preparation = this.#beginConsumerLoginPreparation(consumerPolicyId);
    try {
      return await Promise.race([
        this.#resolveConsumerRequirement(consumerPolicyId, preparation),
        this.#waitForConsumerLoginPreparationDeadline(preparation),
      ]);
    } finally {
      this.#finishConsumerLoginPreparation(preparation);
    }
  }

  async #resolveConsumerRequirement(
    consumerPolicyId: ConsumerPolicyId,
    preparation?: ConsumerLoginPreparation,
  ): Promise<BrowserAuthConsumerResult> {
    let observedSession: SessionLoadOutcome | undefined;
    if (this.#snapshot.status !== 'unauthenticated') {
      const session = await this.#loadSession(
        preparation ? { signal: preparation.controller.signal } : undefined,
      );
      const interrupted = this.#consumerLoginPreparationInterruption(preparation);
      if (interrupted) return interrupted;
      observedSession = session;
      if (session.kind === 'authenticated') return this.#publicConsumerResult(session);
      if (session.kind === 'failure') return this.#publicConsumerResult(session);
    }

    const persistent = await this.#refreshPersistentDpopState();
    const interrupted = this.#consumerLoginPreparationInterruption(preparation);
    if (interrupted) return interrupted;
    if ('kind' in persistent) {
      return {
        kind: 'failure',
        failure: persistent,
        presentation: presentAuthFailure(persistent, this.#presentationContext()),
      };
    }
    const authorization = this.#persistentConsumerAuthorization(consumerPolicyId);
    if (authorization) {
      return {
        kind: 'authorized',
        context: {
          kind: 'dpop-consumer',
          transport: 'dpop',
          authorizationClass: 'consumer',
          consumerPolicyId,
        },
        authorization,
      };
    }
    if (persistent.credential && this.#persistentDpopMetadata) {
      const reason = this.#persistentDpopMetadata.consumerPolicyIds.includes(
        consumerPolicyId,
      )
        ? 'reauth-required'
        : 'consumer-not-authorized';
      const failure: AuthAdapterFailure = {
        kind: 'terminal',
        stage: 'grant-exchange',
        reason,
      };
      return {
        kind: 'failure',
        failure,
        presentation: presentAuthFailure(failure, this.#presentationContext()),
      };
    }

    const outcome = observedSession ?? await (preparation
      ? this.#reloadSession({
          signal: preparation.controller.signal,
          requireFreshResponse: true,
        })
      : this.#loadSession());
    const sessionInterrupted = this.#consumerLoginPreparationInterruption(preparation);
    if (sessionInterrupted) return sessionInterrupted;
    if (outcome.kind === 'authenticated') {
      return {
        kind: 'authorized',
        context: {
          kind: 'cookie-session',
          transport: this.#isEmbeddedSurface() ? 'embed-cookie' : 'primary-cookie',
          authorizationClass: 'full-session',
        },
      };
    }
    if (outcome.kind !== 'unauthenticated') return this.#publicConsumerResult(outcome);
    if (!preparation) return this.#publicConsumerResult(outcome);

    const preparationFailure = await this.#prepareEmbedConsumerLogin(
      consumerPolicyId,
      outcome.reason,
      preparation,
    );
    if (preparationFailure) return preparationFailure;
    return this.#publicConsumerResult(outcome);
  }

  openTopLevelWorkshop(returnTo: string): boolean {
    return this.#surface === 'workshop-tavern-iframe'
      && this.#ports.externalBrowser.openWorkshop(returnTo);
  }

  startLogin(
    intent: BrowserAuthLoginIntent,
    options: BrowserAuthLoginOptions = {},
  ): void {
    this.#invalidateConsumerLoginPreparation();
    const externalBridge = this.#ports.externalBrowser.currentCapability();
    const configuredSurface = this.#surface;
    const surface = configuredSurface === 'wiki-iframe' && externalBridge
      ? 'tauri-wiki-iframe'
      : configuredSurface;
    const returnTo = this.#resolveReturnTo(surface, options.returnTo);
    if (!returnTo) {
      const plan: AuthPlan = {
        kind: 'cookie-session',
        navigation: 'popup',
        session: this.#isTopLevelSurface(surface) ? 'primary-cookie' : 'embed-cookie',
      };
      const meta: FlowMeta = {
        intent,
        plan,
        protocolSurface: protocolSurfaceFor(surface, intent),
        returnTo: this.#ports.navigation.currentReturnTo(),
        surface,
      };
      this.#beginFlow(meta, 'authorizing').fail({
        kind: 'terminal',
        stage: 'navigation',
        reason: 'invalid-request',
      });
      return;
    }
    if (surface === 'workshop-tavern-iframe') {
      this.#startWorkshopEmbedLogin(intent, surface, returnTo, externalBridge);
      return;
    }
    const decision = selectAuthPlan({
      surface,
      accessClass: 'full-session',
      capabilities: {
        // Milestone one is behavior-preserving: the legacy Wiki flow assumes
        // Cookie transport and does not probe it.
        embedCookieRoundTrip: 'available',
        dpopKey: 'unavailable',
        storageAccess: 'unknown',
        externalBrowser: externalBridge ? 'available' : 'unavailable',
      },
      consumerPolicyId: null,
      preferredTopLevelNavigation: this.#preferredTopLevelNavigation(surface),
    });

    if (decision.kind !== 'selected') {
      const plan: AuthPlan = {
        kind: 'cookie-session',
        navigation: 'popup',
        session: surface === 'wiki-top-level' || surface === 'workshop-top-level'
          ? 'primary-cookie'
          : 'embed-cookie',
      };
      const meta: FlowMeta = {
        intent,
        plan,
        protocolSurface: protocolSurfaceFor(surface, intent),
        returnTo,
        surface,
      };
      const flow = this.#beginFlow(meta, 'authorizing');
      flow.fail({
        kind: 'capability-unavailable',
        reason: 'verified-host-unsupported',
      });
      return;
    }

    const meta: FlowMeta = {
      intent,
      plan: decision.plan,
      protocolSurface: protocolSurfaceFor(surface, intent),
      returnTo,
      surface,
    };
    if (decision.plan.navigation === 'external-browser' && externalBridge) {
      this.#startExternalLogin(meta, externalBridge);
      return;
    }
    this.#startPopupOrRedirect(meta);
  }

  startConsumerLogin(
    consumerPolicyId: ConsumerPolicyId,
    options: BrowserAuthLoginOptions = {},
  ): void {
    if (
      this.#attempt?.flow.isActive()
      && this.#attempt.meta.surface === 'wiki-iframe'
    ) return;
    const prepared = this.#preparedEmbedConsumerLogin;
    if (
      prepared
      && this.#matchesPreparedEmbedConsumer(
        prepared,
        consumerPolicyId,
        options.returnTo,
      )
    ) {
      this.#invalidateConsumerLoginPreparation();
      const flow = this.#beginFlow(prepared.meta, 'authorizing');
      this.#startCookieNavigation(flow, prepared.meta);
      return;
    }
    this.#invalidateConsumerLoginPreparation();

    const externalBridge = this.#ports.externalBrowser.currentCapability();
    const configuredSurface = this.#surface;
    const surface = configuredSurface === 'wiki-iframe' && externalBridge
      ? 'tauri-wiki-iframe'
      : configuredSurface;
    const returnTo = this.#resolveReturnTo(surface, options.returnTo);
    const preferredTopLevelNavigation = this.#preferredTopLevelNavigation(surface);
    const initialPlan: AuthPlan = {
      kind: 'cookie-session',
      navigation: externalBridge
        ? 'external-browser'
        : this.#isTopLevelSurface(surface)
          ? preferredTopLevelNavigation
          : 'popup',
      session: this.#isTopLevelSurface(surface) ? 'primary-cookie' : 'embed-cookie',
    };
    const initialMeta: FlowMeta = {
      intent: 'prompt',
      plan: initialPlan,
      protocolSurface: protocolSurfaceFor(surface, 'prompt'),
      returnTo: returnTo ?? this.#ports.navigation.currentReturnTo(),
      surface,
    };
    const flow = this.#beginFlow(initialMeta, 'probing');
    if (!returnTo) {
      flow.fail({
        kind: 'terminal',
        stage: 'navigation',
        reason: 'invalid-request',
      });
      return;
    }
    if (configuredSurface === 'wiki-iframe' && !externalBridge) {
      flow.fail(unexpectedFailure('capability-probe'));
      return;
    }

    const popup = initialPlan.navigation === 'popup'
      ? this.#ports.navigation.reservePopup()
      : null;
    const storageAccess = !externalBridge && initialMeta.protocolSurface === 'embed'
      ? this.#ports.storageAccess.request()
      : undefined;
    const attempt: BrowserAttempt = externalBridge
      ? {
          kind: 'external',
          flow,
          meta: initialMeta,
          resultAccepted: false,
        }
      : {
          kind: 'popup',
          flow,
          meta: initialMeta,
          popup,
          requestId: this.#ports.navigation.createRequestId(),
          reserved: initialPlan.navigation === 'popup',
          resultAccepted: false,
          ...(storageAccess ? { storageAccess } : {}),
        };
    if (attempt.kind === 'popup' && storageAccess) {
      attempt.primarySessionProbe = storageAccess.then((result) => (
        result.granted
          ? this.#adoptPrimarySession()
          : { fallbackSynchronized: false, sessionReady: false }
      ));
    }
    this.#attempt = attempt;
    flow.setDeadline(
      this.#ports.clock.now() + AUTH_PREFLIGHT_TIMEOUT_MS,
      {
        kind: 'retryable',
        stage: 'session-confirmation',
        reason: 'deadline-exceeded',
      },
    );

    void this.#runConsumerLogin(
      flow,
      attempt,
      initialMeta,
      consumerPolicyId,
      externalBridge,
    );
  }

  async fetchConsumer(
    consumerPolicyId: ConsumerPolicyId,
    input: string | URL,
    init: RequestInit = {},
  ): Promise<Response> {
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
      return this.#ports.dpop.request(url.toString(), {
        ...requestInit,
        credentials: 'include',
      });
    }

    if (this.#snapshot.status !== 'unauthenticated') {
      const session = await this.#loadSession();
      if (session.kind === 'authenticated') {
        return this.#ports.dpop.request(url.toString(), {
          ...requestInit,
          credentials: 'include',
        });
      }
      if (session.kind === 'failure' || session.kind === 'superseded') {
        return new Response(null, { status: 503 });
      }
    }

    const persistent = await this.#refreshPersistentDpopState();
    if ('kind' in persistent) return new Response(null, { status: 503 });
    if (!persistent.credential) return new Response(null, { status: 401 });
    if (
      !this.#persistentDpopMetadata?.consumerPolicyIds.includes(consumerPolicyId)
    ) {
      return this.#tokenExchangeErrorResponse('consumer-not-authorized', 403);
    }

    const exchanged = await this.#exchangeDpopAccessToken(consumerPolicyId);
    if (exchanged.kind === 'response') return exchanged.response;
    let credential = exchanged.credential;
    let response = await this.#sendDpopConsumerRequest(
      credential,
      url,
      requestInit,
    );
    if (response.status !== 401) return response;

    const current = this.#consumerCredentials.get(consumerPolicyId);
    if (current?.accessToken === credential.accessToken) {
      this.#removeConsumerCredential(consumerPolicyId);
    }
    const recovery = await this.#exchangeDpopAccessToken(consumerPolicyId);
    if (recovery.kind === 'response') return recovery.response;
    credential = recovery.credential;
    response = await this.#sendDpopConsumerRequest(
      credential,
      url,
      requestInit,
    );
    return response;
  }

  cancelLogin(): void {
    this.#invalidateConsumerLoginPreparation();
    this.#coordinator.cancel('dismissed');
  }

  expireSession(): void {
    this.#invalidateConsumerLoginPreparation();
    this.#invalidateSessionRequest();
    this.#clearConsumerCredentials();
    void this.#applySession({ authenticated: false, reason: 'unknown' });
  }

  async logout(): Promise<BrowserAuthLogoutResult> {
    this.#invalidateConsumerLoginPreparation();
    this.#coordinator.cancel('replaced');
    const rejectedGeneration = this.#persistentDpopState?.generation;
    this.#dropDpopMemory();
    this.#logoutController?.abort(new DOMException('Logout replaced', 'AbortError'));
    const controller = new AbortController();
    this.#logoutController = controller;
    let outcome: AuthHttpResult<undefined>;
    let broadcasted = false;
    if (this.#ports.dpopStorage.isSupported()) {
      const cleared = await this.#ports.dpopStorage.clear();
      if (cleared.kind === 'failure') {
        if (rejectedGeneration) {
          this.#rejectPersistentDpopGeneration(rejectedGeneration);
        }
        const failure = this.#storageFailure();
        return {
          kind: 'failure',
          failure,
          presentation: presentAuthFailure(failure, this.#presentationContext()),
        };
      }
      this.#adoptPersistentDpopState(cleared.state);
      if (cleared.kind === 'committed') {
        this.#ports.sessionBroadcast.broadcast();
        broadcasted = true;
      }
    }
    try {
      outcome = await this.#ports.http.logout(controller.signal);
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error)) {
        const failure = unexpectedFailure('credential-establishment');
        return {
          kind: 'failure',
          failure,
          presentation: presentAuthFailure(failure, this.#presentationContext()),
        };
      }
      const failure = unexpectedFailure('credential-establishment');
      return {
        kind: 'failure',
        failure,
        presentation: presentAuthFailure(failure, this.#presentationContext()),
      };
    } finally {
      if (this.#logoutController === controller) this.#logoutController = undefined;
    }
    if (outcome.kind === 'failure') {
      return {
        kind: 'failure',
        failure: outcome.failure,
        presentation: presentAuthFailure(outcome.failure, this.#presentationContext()),
      };
    }
    this.#invalidateSessionRequest();
    void this.#applySession({ authenticated: false, reason: 'unknown' });
    if (!broadcasted) this.#ports.sessionBroadcast.broadcast();
    return { kind: 'success' };
  }

  #beginFlow(
    meta: FlowMeta,
    phase: Exclude<AuthFlowPhase, 'idle' | 'failed' | 'cancelled'>,
  ): AuthFlowHandle<BrowserAuthLoginResult> {
    const flow = this.#coordinator.begin(phase);
    this.#flowMeta.set(flow.generation, meta);
    return flow;
  }

  #matchesPreparedEmbedConsumer(
    prepared: PreparedEmbedConsumerLogin,
    consumerPolicyId: ConsumerPolicyId,
    returnTo?: string,
  ): boolean {
    return this.#surface === 'wiki-iframe'
      && this.#ports.externalBrowser.currentCapability() === null
      && prepared.consumerPolicyId === consumerPolicyId
      && prepared.meta.returnTo === this.#resolveReturnTo('wiki-iframe', returnTo);
  }

  #beginConsumerLoginPreparation(
    consumerPolicyId: ConsumerPolicyId,
  ): ConsumerLoginPreparation {
    this.#invalidateConsumerLoginPreparation();
    const controller = new AbortController();
    const preparation = {
      consumerPolicyId,
      controller,
      generation: this.#consumerLoginPreparationGeneration,
    };
    this.#consumerLoginPreparation = preparation;
    return preparation;
  }

  #finishConsumerLoginPreparation(preparation: ConsumerLoginPreparation): void {
    if (this.#consumerLoginPreparation !== preparation) return;
    this.#consumerLoginPreparation = undefined;
    preparation.controller.abort(
      new DOMException('Consumer login preparation completed', 'AbortError'),
    );
  }

  #invalidateConsumerLoginPreparation(): void {
    this.#consumerLoginPreparation?.controller.abort(
      new DOMException('Consumer login preparation replaced', 'AbortError'),
    );
    this.#consumerLoginPreparation = undefined;
    this.#consumerLoginPreparationGeneration += 1;
    this.#preparedEmbedConsumerLogin = undefined;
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

  #consumerLoginPreparationInterruption(
    preparation?: ConsumerLoginPreparation,
  ): Extract<BrowserAuthConsumerResult, { kind: 'failure' | 'superseded' }>
    | undefined {
    if (!preparation) return undefined;
    if (preparation.generation !== this.#consumerLoginPreparationGeneration) {
      return { kind: 'superseded' };
    }
    if (!preparation.controller.signal.aborted) return undefined;
    return this.#consumerFailure({
      kind: 'retryable',
      stage: 'capability-probe',
      reason: 'deadline-exceeded',
    });
  }

  async #waitForConsumerLoginPreparationDeadline(
    preparation: ConsumerLoginPreparation,
  ): Promise<Extract<BrowserAuthConsumerResult, { kind: 'failure' | 'superseded' }>> {
    try {
      await this.#ports.clock.delay(
        AUTH_PREFLIGHT_TIMEOUT_MS,
        preparation.controller.signal,
      );
    } catch {
      return { kind: 'superseded' };
    }
    if (preparation.generation !== this.#consumerLoginPreparationGeneration) {
      return { kind: 'superseded' };
    }
    return this.#consumerFailure({
      kind: 'retryable',
      stage: 'capability-probe',
      reason: 'deadline-exceeded',
    });
  }

  async #prepareEmbedConsumerLogin(
    consumerPolicyId: ConsumerPolicyId,
    reason: UnauthenticatedReason,
    preparation: ConsumerLoginPreparation,
  ): Promise<
    Extract<BrowserAuthConsumerResult, { kind: 'failure' | 'superseded' }>
    | undefined
  > {
    if (
      this.#surface !== 'wiki-iframe'
      || this.#ports.externalBrowser.currentCapability() !== null
    ) return undefined;

    const returnTo = this.#resolveReturnTo('wiki-iframe', undefined);
    if (!returnTo) {
      return this.#consumerFailure({
        kind: 'terminal',
        stage: 'navigation',
        reason: 'invalid-request',
      });
    }
    try {
      const probe = await this.#ports.http.probeEmbedCookie(
        preparation.controller.signal,
      );
      const interrupted = this.#consumerLoginPreparationInterruption(preparation);
      if (interrupted) return interrupted;
      if (probe.kind === 'failure') return this.#consumerFailure(probe.failure);

      const decision = selectAuthPlan({
        surface: 'wiki-iframe',
        accessClass: 'consumer',
        capabilities: {
          embedCookieRoundTrip: 'available',
          dpopKey: 'unavailable',
          storageAccess: 'unknown',
          externalBrowser: 'unavailable',
        },
        consumerPolicyId,
        preferredTopLevelNavigation: 'popup',
      });
      if (
        decision.kind !== 'selected'
        || decision.plan.kind !== 'cookie-session'
        || decision.plan.navigation !== 'popup'
      ) {
        return this.#consumerFailure(unexpectedFailure('capability-probe'));
      }
      const selectionInterrupted = this.#consumerLoginPreparationInterruption(preparation);
      if (selectionInterrupted) return selectionInterrupted;
      this.#preparedEmbedConsumerLogin = {
        consumerPolicyId,
        meta: {
          intent: 'prompt',
          plan: decision.plan,
          protocolSurface: 'embed',
          returnTo,
          surface: 'wiki-iframe',
        },
        reason,
      };
      return undefined;
    } catch (error) {
      const interrupted = this.#consumerLoginPreparationInterruption(preparation);
      if (interrupted) return interrupted;
      if (isAbortError(error)) return { kind: 'superseded' };
      return this.#consumerFailure(unexpectedFailure('capability-probe'));
    }
  }

  async #runConsumerLogin(
    flow: AuthFlowHandle<BrowserAuthLoginResult>,
    attempt: BrowserAttempt,
    initialMeta: FlowMeta,
    consumerPolicyId: ConsumerPolicyId,
    bridge: ReturnType<BrowserAuthPorts['externalBrowser']['currentCapability']>,
  ): Promise<void> {
    try {
      const existingSession = await this.#reloadSession({
        signal: flow.signal,
        requireFreshResponse: true,
      });
      if (!flow.isActive()) return;
      if (existingSession.kind === 'authenticated') {
        if (attempt.kind === 'popup' && attempt.popup) {
          this.#ports.navigation.closePopup(attempt.popup);
        }
        flow.complete({
          kind: 'authenticated',
          intent: initialMeta.intent,
          session: existingSession.session,
          context: {
            kind: 'cookie-session',
            transport: this.#isEmbeddedSurface() ? 'embed-cookie' : 'primary-cookie',
            authorizationClass: 'full-session',
          },
        });
        return;
      }
      const adoption = attempt.kind === 'popup'
        ? await attempt.primarySessionProbe
        : undefined;
      if (!flow.isActive()) return;
      if (adoption?.sessionReady && this.#session) {
        if (attempt.kind === 'popup' && attempt.popup) {
          this.#ports.navigation.closePopup(attempt.popup);
        }
        flow.complete({
          kind: 'authenticated',
          intent: initialMeta.intent,
          session: this.#session,
          context: {
            kind: 'cookie-session',
            transport: 'embed-cookie',
            authorizationClass: 'full-session',
          },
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

      if (this.#isTopLevelSurface(initialMeta.surface)) {
        const decision = selectAuthPlan({
          surface: initialMeta.surface,
          accessClass: 'consumer',
          capabilities: {
            embedCookieRoundTrip: 'available',
            dpopKey: 'unavailable',
            storageAccess: 'unknown',
            externalBrowser: 'unavailable',
          },
          consumerPolicyId,
          preferredTopLevelNavigation: initialMeta.plan.navigation === 'redirect'
            ? 'redirect'
            : 'popup',
        });
        if (decision.kind !== 'selected' || decision.plan.kind !== 'cookie-session') {
          flow.fail(unexpectedFailure('capability-probe'));
          return;
        }
        this.#continueConsumerCookieLogin(
          flow,
          attempt,
          { ...initialMeta, plan: decision.plan },
          null,
        );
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
      const probe = await this.#ports.http.probeEmbedCookie(flow.signal);
      if (!flow.isActive()) return;
      if (probe.kind === 'success') {
        const decision = selectAuthPlan({
          surface: initialMeta.surface,
          accessClass: 'consumer',
          capabilities: {
            embedCookieRoundTrip: 'available',
            dpopKey: 'unavailable',
            storageAccess: 'unknown',
            externalBrowser: bridge ? 'available' : 'unavailable',
          },
          consumerPolicyId,
          preferredTopLevelNavigation: 'popup',
        });
        if (decision.kind !== 'selected' || decision.plan.kind !== 'cookie-session') {
          flow.fail(unexpectedFailure('capability-probe'));
          return;
        }
        this.#continueConsumerCookieLogin(
          flow,
          attempt,
          { ...initialMeta, plan: decision.plan },
          bridge,
        );
        return;
      }
      if (probe.failure.kind !== 'capability-unavailable') {
        flow.fail(probe.failure);
        return;
      }

      const dpopSupported = this.#ports.dpop.isSupported();
      const decision = selectAuthPlan({
        surface: initialMeta.surface,
        accessClass: 'consumer',
        capabilities: {
          embedCookieRoundTrip: 'unavailable',
          dpopKey: dpopSupported ? 'available' : 'unavailable',
          storageAccess: 'unknown',
          externalBrowser: bridge ? 'available' : 'unavailable',
        },
        consumerPolicyId,
        preferredTopLevelNavigation: 'popup',
      });
      if (
        decision.kind !== 'selected'
        || decision.plan.kind !== 'dpop-consumer'
        || decision.plan.navigation !== 'external-browser'
        || !bridge
        || attempt.kind !== 'external'
      ) {
        flow.fail(probe.failure);
        return;
      }

      const meta: FlowMeta = { ...initialMeta, plan: decision.plan };
      attempt.meta = meta;
      this.#flowMeta.set(flow.generation, meta);
      flow.transition('establishing-session');
      const baseline = await this.#refreshPersistentDpopState();
      if (!flow.isActive()) return;
      if ('kind' in baseline) {
        flow.fail(baseline);
        return;
      }
      const keyResult = await this.#ports.dpop.createKey();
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
      } catch {
        flow.fail({
          kind: 'terminal',
          stage: 'attempt-create',
          reason: 'invalid-request',
        });
        return;
      }
      const createdResult = await this.#ports.http.createDpopAttempt(
        boundAttempt,
        flow.signal,
      );
      if (!flow.isActive()) return;
      if (createdResult.kind === 'failure') {
        flow.fail(createdResult.failure);
        return;
      }
      const created = createdResult.value;
      const now = this.#ports.clock.now();
      const deadline = validFutureDeadline(created.expiresAt, now);
      if (
        deadline === null
        || !sameBoundDpopAttempt(created.attempt, binding)
        || !exactDpopStartUrl(
          created.startUrl,
          this.#ports.navigation.currentOrigin(),
          binding.attemptId,
        )
      ) {
        flow.fail({
          kind: 'terminal',
          stage: 'attempt-create',
          reason: 'invalid-credential',
        });
        return;
      }
      flow.setDeadline(deadline, {
        kind: 'retryable',
        stage: 'result-poll',
        reason: 'deadline-exceeded',
      });
      if (!this.#ports.externalBrowser.open(bridge, created.startUrl)) {
        flow.fail({
          kind: 'terminal',
          stage: 'navigation',
          reason: 'navigation-unavailable',
        });
        return;
      }
      this.#setFlow({
        generation: flow.generation,
        phase: 'waiting-result',
        notice: '已请求系统浏览器打开 Discord。完成授权后返回 TauriTavern，本页面会自动继续。',
      });

      let delayMs = EMBED_AUTH_RESULT_POLL_INITIAL_DELAY_MS;
      while (flow.isActive()) {
        await this.#ports.clock.delay(delayMs, flow.signal);
        if (!flow.isActive()) return;
        const polled = await this.#ports.http.pollDpopAttempt(
          boundAttempt,
          created.pollSecret,
          flow.signal,
        );
        if (!flow.isActive()) return;
        if (polled.kind === 'failure') {
          flow.fail(polled.failure);
          return;
        }
        if (polled.value.status === 'pending') {
          delayMs = Math.min(delayMs * 2, EMBED_AUTH_RESULT_POLL_MAX_DELAY_MS);
          continue;
        }
        if (polled.value.status === 'cancelled') {
          this.#completeUserCancelled(flow, initialMeta.intent);
          return;
        }
        if (polled.value.status === 'failed') {
          flow.fail({
            kind: 'terminal',
            stage: 'oauth-callback',
            reason: 'invalid-credential',
          });
          return;
        }

        const grantMetadata = decodeDpopGrantMetadata(polled.value.grant);
        const grantNowSeconds = Math.floor(this.#ports.clock.now() / 1_000);
        if (
          grantMetadata === null
          || grantMetadata.issuedAt > grantNowSeconds + 1
          || grantMetadata.expiresAt <= grantNowSeconds
          || grantMetadata.jkt !== binding.jkt
          || !grantMetadata.consumerPolicyIds.includes(consumerPolicyId)
          || !sameBoundDpopAttempt(polled.value.attempt, binding)
        ) {
          flow.fail({
            kind: 'terminal',
            stage: 'credential-establishment',
            reason: 'invalid-credential',
          });
          return;
        }
        const credential = Object.freeze({
          privateKey: keyResult.value.key.privateKey,
          publicJwk: keyResult.value.key.publicJwk,
          grant: polled.value.grant,
        }) satisfies AuthDpopPersistentCredential;
        const installed = await this.#ports.dpopStorage.writeCredential(
          baseline.generation,
          credential,
        );
        if (!flow.isActive()) {
          if (installed.kind === 'committed') {
            const restored = baseline.credential
              ? await this.#ports.dpopStorage.writeCredential(
                  installed.state.generation,
                  baseline.credential,
                )
              : await this.#ports.dpopStorage.clear(installed.state.generation);
            if (restored.kind !== 'failure') {
              this.#adoptPersistentDpopState(restored.state);
            } else {
              this.#dropDpopMemory();
            }
          }
          return;
        }
        if (installed.kind === 'failure') {
          flow.fail(this.#storageFailure());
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
          context: {
            kind: 'dpop-consumer',
            transport: 'dpop',
            authorizationClass: 'consumer',
            consumerPolicyId,
          },
        });
        return;
      }
    } catch (error) {
      if (!flow.isActive() || flow.signal.aborted || isAbortError(error)) return;
      flow.fail(unexpectedFailure('result-poll'));
    }
  }

  #continueConsumerCookieLogin(
    flow: AuthFlowHandle<BrowserAuthLoginResult>,
    attempt: BrowserAttempt,
    meta: FlowMeta,
    bridge: ReturnType<BrowserAuthPorts['externalBrowser']['currentCapability']>,
  ): void {
    attempt.meta = meta;
    this.#flowMeta.set(flow.generation, meta);
    if (meta.plan.navigation === 'external-browser') {
      if (!bridge || attempt.kind !== 'external') {
        flow.fail({
          kind: 'terminal',
          stage: 'navigation',
          reason: 'navigation-unavailable',
        });
        return;
      }
      flow.transition('authorizing');
      this.#runExternalLogin(flow, attempt, meta, bridge);
      return;
    }
    if (meta.plan.navigation === 'redirect') {
      if (!this.#isTopLevelSurface(meta.surface)) {
        flow.fail({
          kind: 'terminal',
          stage: 'navigation',
          reason: 'navigation-unavailable',
        });
        return;
      }
      this.#startRedirect(flow, meta);
      return;
    }
    if (attempt.kind !== 'popup' || !attempt.popup) {
      if (this.#isTopLevelSurface(meta.surface)) {
        this.#startRedirect(flow, meta);
        return;
      }
      flow.fail({
        kind: 'terminal',
        stage: 'navigation',
        reason: 'navigation-unavailable',
      });
      return;
    }
    this.#startReservedPopupNavigation(flow, attempt, meta);
  }

  #startWorkshopEmbedLogin(
    intent: BrowserAuthLoginIntent,
    surface: Extract<AuthSurface, 'workshop-tavern-iframe'>,
    returnTo: string,
    bridge: ReturnType<BrowserAuthPorts['externalBrowser']['currentCapability']>,
  ): void {
    const initialMeta: FlowMeta = {
      intent,
      plan: {
        kind: 'cookie-session',
        navigation: bridge ? 'external-browser' : 'popup',
        session: 'embed-cookie',
      },
      protocolSurface: 'embed',
      returnTo,
      surface,
    };
    const flow = this.#beginFlow(initialMeta, 'probing');
    const attempt: BrowserAttempt = bridge
      ? {
          kind: 'external',
          flow,
          meta: initialMeta,
          resultAccepted: false,
        }
      : {
          kind: 'popup',
          flow,
          meta: initialMeta,
          popup: this.#ports.navigation.reservePopup(),
          requestId: this.#ports.navigation.createRequestId(),
          reserved: true,
          resultAccepted: false,
        };
    this.#attempt = attempt;
    flow.setDeadline(
      this.#ports.clock.now() + AUTH_PREFLIGHT_TIMEOUT_MS,
      {
        kind: 'retryable',
        stage: 'session-confirmation',
        reason: 'deadline-exceeded',
      },
    );

    void (async () => {
      try {
        const existingSession = await this.#reloadSession({
          signal: flow.signal,
          requireFreshResponse: true,
        });
        if (!flow.isActive()) return;
        if (existingSession.kind === 'authenticated') {
          if (attempt.kind === 'popup' && attempt.popup) {
            this.#ports.navigation.closePopup(attempt.popup);
          }
          flow.complete({
            kind: 'authenticated',
            intent,
            session: existingSession.session,
            context: {
              kind: 'cookie-session',
              transport: 'embed-cookie',
              authorizationClass: 'full-session',
            },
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
        if (attempt.kind === 'popup' && !attempt.popup) {
          flow.fail({
            kind: 'terminal',
            stage: 'navigation',
            reason: 'navigation-unavailable',
          });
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
        const probe = await this.#ports.http.probeEmbedCookie(flow.signal);
        if (!flow.isActive()) return;
        if (probe.kind === 'failure') {
          if (probe.failure.kind === 'capability-unavailable') {
            const decision = selectAuthPlan({
              surface,
              accessClass: 'full-session',
              capabilities: {
                embedCookieRoundTrip: 'unavailable',
                dpopKey: 'unavailable',
                storageAccess: 'unknown',
                externalBrowser: bridge ? 'available' : 'unavailable',
              },
              consumerPolicyId: null,
              preferredTopLevelNavigation: 'popup',
            });
            if (decision.kind !== 'unavailable') {
              flow.fail({
                kind: 'terminal',
                stage: 'capability-probe',
                reason: 'invalid-schema',
              });
              return;
            }
          }
          flow.fail(probe.failure);
          return;
        }

        const decision = selectAuthPlan({
          surface,
          accessClass: 'full-session',
          capabilities: {
            embedCookieRoundTrip: 'available',
            dpopKey: 'unavailable',
            storageAccess: 'unknown',
            externalBrowser: bridge ? 'available' : 'unavailable',
          },
          consumerPolicyId: null,
          preferredTopLevelNavigation: 'popup',
        });
        if (decision.kind !== 'selected') {
          flow.fail({
            kind: 'terminal',
            stage: 'capability-probe',
            reason: 'session-invalid',
          });
          return;
        }
        const meta: FlowMeta = { ...initialMeta, plan: decision.plan };
        attempt.meta = meta;
        this.#flowMeta.set(flow.generation, meta);
        if (decision.plan.navigation === 'external-browser') {
          if (!bridge || attempt.kind !== 'external') {
            flow.fail({
              kind: 'terminal',
              stage: 'navigation',
              reason: 'navigation-unavailable',
            });
            return;
          }
          flow.transition('authorizing');
          flow.setDeadline(
            this.#ports.clock.now() + AUTH_PREFLIGHT_TIMEOUT_MS,
            {
              kind: 'retryable',
              stage: 'attempt-create',
              reason: 'deadline-exceeded',
            },
          );
          this.#runExternalLogin(flow, attempt, meta, bridge);
          return;
        }
        if (attempt.kind !== 'popup') {
          flow.fail({
            kind: 'terminal',
            stage: 'navigation',
            reason: 'navigation-unavailable',
          });
          return;
        }
        this.#startReservedPopupNavigation(flow, attempt, meta);
      } catch (error) {
        if (!flow.isActive() || flow.signal.aborted || isAbortError(error)) return;
        flow.fail(unexpectedFailure('capability-probe'));
      }
    })();
  }

  #startPopupOrRedirect(meta: FlowMeta): void {
    const flow = this.#beginFlow(meta, 'authorizing');
    this.#startCookieNavigation(flow, meta);
  }

  #startCookieNavigation(
    flow: AuthFlowHandle<BrowserAuthLoginResult>,
    meta: FlowMeta,
  ): void {
    if (meta.plan.navigation === 'redirect') {
      this.#startRedirect(flow, meta);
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

    const requestId = this.#ports.navigation.createRequestId();
    // The request call must be initiated synchronously in the user click.
    const storageAccess = meta.protocolSurface === 'embed'
      ? this.#ports.storageAccess.request()
      : undefined;
    const popup = this.#ports.navigation.reservePopup();
    if (!popup && this.#isTopLevelSurface(meta.surface)) {
      this.#startRedirect(flow, meta);
      return;
    }
    if (!popup) {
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
      popup,
      requestId,
      reserved: true,
      resultAccepted: false,
      ...(storageAccess ? { storageAccess } : {}),
    };
    if (storageAccess) {
      attempt.primarySessionProbe = storageAccess.then((result) => (
        result.granted
          ? this.#adoptPrimarySession()
          : { fallbackSynchronized: false, sessionReady: false }
      ));
    }
    this.#attempt = attempt;
    this.#startReservedPopupNavigation(flow, attempt, meta);

    if (meta.protocolSurface === 'embed') {
      void (storageAccess ?? Promise.resolve({ attempted: false, granted: false }))
        .then((result) => {
          if (!flow.isActive() || result.granted || !result.attempted) return;
          this.#setFlow({
            generation: flow.generation,
            phase: this.#snapshot.flow.phase,
            notice: 'Safari 未授予嵌入存储访问，登录后请允许访问 DaoYuan 的登录状态。',
          });
        });
    }
  }

  #startReservedPopupNavigation(
    flow: AuthFlowHandle<BrowserAuthLoginResult>,
    attempt: PopupAttempt,
    meta: FlowMeta,
  ): void {
    const popup = attempt.popup;
    if (!popup) {
      flow.fail({
        kind: 'terminal',
        stage: 'navigation',
        reason: 'navigation-unavailable',
      });
      return;
    }
    flow.transition('authorizing');
    flow.setDeadline(
      this.#ports.clock.now() + AUTH_PREFLIGHT_TIMEOUT_MS,
      {
        kind: 'retryable',
        stage: 'attempt-create',
        reason: 'deadline-exceeded',
      },
    );
    if (meta.protocolSurface === 'embed') {
      void attempt.primarySessionProbe?.then((ready) => {
        if (!ready.sessionReady || !flow.isActive() || attempt.resultAccepted) return;
        this.#acceptAuthResult(attempt, {
          type: AUTH_POPUP_MESSAGE_TYPE,
          ok: true,
          surface: 'embed',
        }, { embedSessionReady: true });
        this.#ports.navigation.closePopup(popup);
      });
    }
    void (async () => {
      try {
        const started = await this.#ports.http.createDiscordStart({
          surface: meta.protocolSurface,
          mode: 'popup',
          returnTo: meta.returnTo,
          requestId: attempt.requestId,
          legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
        }, flow.signal);
        if (!flow.isActive() || attempt.resultAccepted) return;
        if (started.kind === 'failure') {
          this.#ports.navigation.closePopup(popup);
          flow.fail(started.failure);
          return;
        }
        if (!this.#ports.navigation.navigatePopup(popup, started.value.authorizeUrl)) {
          if (this.#isTopLevelSurface(meta.surface)) {
            this.#ports.navigation.closePopup(popup);
            this.#navigateRedirect(flow, meta, started.value.authorizeUrl);
            return;
          }
          this.#ports.navigation.closePopup(popup);
          flow.fail({
            kind: 'terminal',
            stage: 'navigation',
            reason: 'navigation-unavailable',
          });
          return;
        }
        attempt.reserved = false;
        this.#ports.navigation.focusPopup(popup);
        flow.transition('waiting-result');
        flow.setDeadline(
          this.#ports.clock.now() + EMBED_AUTH_RESULT_POLL_TIMEOUT_MS,
          {
            kind: 'retryable',
            stage: 'result-poll',
            reason: 'deadline-exceeded',
          },
        );
        if (meta.protocolSurface !== 'embed') return;
        void this.#waitForEmbedSession(attempt);
      } catch (error) {
        if (!flow.isActive() || flow.signal.aborted || isAbortError(error)) return;
        this.#ports.navigation.closePopup(popup);
        flow.fail(unexpectedFailure('attempt-create'));
      }
    })();
  }

  #startRedirect(
    flow: AuthFlowHandle<BrowserAuthLoginResult>,
    meta: FlowMeta,
    popup?: AuthPopupHandle | null,
  ): void {
    if (popup) this.#ports.navigation.closePopup(popup);
    flow.transition('authorizing');
    flow.setDeadline(
      this.#ports.clock.now() + AUTH_PREFLIGHT_TIMEOUT_MS,
      {
        kind: 'retryable',
        stage: 'attempt-create',
        reason: 'deadline-exceeded',
      },
    );
    void (async () => {
      try {
        const started = await this.#ports.http.createDiscordStart({
          surface: meta.protocolSurface,
          mode: 'redirect',
          returnTo: meta.returnTo,
          legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
        }, flow.signal);
        if (!flow.isActive()) return;
        if (started.kind === 'failure') {
          flow.fail(started.failure);
          return;
        }
        this.#navigateRedirect(flow, meta, started.value.authorizeUrl);
      } catch (error) {
        if (!flow.isActive() || flow.signal.aborted || isAbortError(error)) return;
        flow.fail({
          kind: 'terminal',
          stage: 'navigation',
          reason: 'navigation-unavailable',
        });
      }
    })();
  }

  #navigateRedirect(
    flow: AuthFlowHandle<BrowserAuthLoginResult>,
    meta: FlowMeta,
    authorizeUrl: string,
  ): void {
    this.#ports.navigation.storePendingRedirect({
      surface: meta.protocolSurface,
      returnTo: meta.returnTo,
    });
    this.#ports.navigation.assign(authorizeUrl);
    flow.complete({ kind: 'redirected', intent: meta.intent }, 'cancelled');
  }

  #startExternalLogin(
    meta: FlowMeta,
    bridge: NonNullable<ReturnType<BrowserAuthPorts['externalBrowser']['currentCapability']>>,
  ): void {
    const flow = this.#beginFlow(meta, 'authorizing');
    const attempt: ExternalAttempt = {
      kind: 'external',
      flow,
      meta,
      resultAccepted: false,
    };
    this.#attempt = attempt;
    this.#runExternalLogin(flow, attempt, meta, bridge);
  }

  #runExternalLogin(
    flow: AuthFlowHandle<BrowserAuthLoginResult>,
    attempt: ExternalAttempt,
    meta: FlowMeta,
    bridge: NonNullable<ReturnType<BrowserAuthPorts['externalBrowser']['currentCapability']>>,
  ): void {
    void (async () => {
      try {
        const createdResult = await this.#ports.http.createExternalAttempt(
          meta.returnTo,
          DAOYUAN_WIKI_LEGAL_VERSION,
          flow.signal,
        );
        if (!flow.isActive()) return;
        if (createdResult.kind === 'failure') {
          flow.fail(createdResult.failure);
          return;
        }
        const created = createdResult.value;
        const now = this.#ports.clock.now();
        const deadline = Date.parse(created.expiresAt);
        if (
          !Number.isFinite(deadline)
          || deadline <= now
          || deadline > now + EXTERNAL_AUTH_ATTEMPT_MAX_TTL_MS
        ) {
          flow.fail({
            kind: 'terminal',
            stage: 'attempt-create',
            reason: 'unauthorized',
          });
          return;
        }
        flow.setDeadline(deadline, {
          kind: 'retryable',
          stage: 'result-poll',
          reason: 'deadline-exceeded',
        });
        if (!this.#ports.externalBrowser.open(bridge, created.startUrl)) {
          flow.fail({
            kind: 'terminal',
            stage: 'navigation',
            reason: 'navigation-unavailable',
          });
          return;
        }
        this.#setFlow({
          generation: flow.generation,
          phase: 'waiting-result',
          notice: '已请求系统浏览器打开 Discord。完成授权后返回 TauriTavern，本页面会自动继续。',
        });

        let delayMs = EMBED_AUTH_RESULT_POLL_INITIAL_DELAY_MS;
        while (flow.isActive()) {
          await this.#ports.clock.delay(delayMs, flow.signal);
          if (!flow.isActive()) return;
          const polled = await this.#ports.http.pollExternalAttempt(
            created.attemptId,
            created.pollSecret,
            flow.signal,
          );
          if (!flow.isActive()) return;
          if (polled.kind === 'failure') {
            flow.fail(polled.failure);
            return;
          }
          if (polled.value.status === 'pending') {
            delayMs = Math.min(delayMs * 2, EMBED_AUTH_RESULT_POLL_MAX_DELAY_MS);
            continue;
          }
          if (polled.value.status === 'succeeded') {
            attempt.resultAccepted = true;
            await this.#finishAuthResult(
              flow,
              meta,
              {
                type: AUTH_POPUP_MESSAGE_TYPE,
                ok: true,
                surface: 'embed',
              },
              { embedSessionReady: true },
            );
            return;
          }
          if (polled.value.status === 'cancelled') {
            this.#completeUserCancelled(flow, meta.intent);
            return;
          }
          flow.fail({
            kind: 'terminal',
            stage: 'oauth-callback',
            reason: 'invalid-credential',
          });
          return;
        }
      } catch (error) {
        if (!flow.isActive() || flow.signal.aborted || isAbortError(error)) return;
        flow.fail(unexpectedFailure('result-poll'));
      }
    })();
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

  async #finishAuthResult(
    flow: AuthFlowHandle<BrowserAuthLoginResult>,
    meta: FlowMeta,
    result: ResolvedAuthResultMessage,
    completion: Readonly<{ embedSessionReady?: boolean }> = {},
  ): Promise<void> {
    try {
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
        ? await attempt.storageAccess
        : undefined;
      if (!flow.isActive()) return;
      let embedSessionReady = completion.embedSessionReady ?? false;
      if (result.surface === 'embed' && storageAccess?.granted && !embedSessionReady) {
        if (
          !attempt
          || attempt.kind !== 'popup'
          || !await this.#ensurePrimarySessionAdopted(attempt)
        ) {
          if (flow.isActive()) {
            flow.fail({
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
          flow.fail({
            kind: 'terminal',
            stage: 'session-confirmation',
            reason: storageAccess?.granted ? 'session-invalid' : 'cookie-missing',
          });
          return;
        }
        const bootstrapped = await this.#ports.http.bootstrapEmbedSession(
          result.grant,
          flow.signal,
        );
        if (!flow.isActive()) return;
        if (bootstrapped.kind === 'failure') {
          // Preserve the legacy embed bootstrap behavior and user-facing copy.
          flow.fail({
            kind: 'terminal',
            stage: 'session-confirmation',
            reason: 'cookie-missing',
          });
          return;
        }
      }
      if (!flow.isActive()) return;

      flow.transition('verifying-session');
      const sessionOutcome = attempt?.kind !== 'external' && embedSessionReady && this.#session
        ? { kind: 'authenticated', session: this.#session } satisfies SessionLoadOutcome
        : await this.#reloadSession({
            signal: flow.signal,
            requireFreshResponse: attempt?.kind === 'external',
          });
      if (!flow.isActive()) return;
      if (sessionOutcome.kind !== 'authenticated') {
        flow.fail(sessionFailure(sessionOutcome));
        return;
      }

      this.#ports.sessionBroadcast.broadcast();
      flow.complete({
        kind: 'authenticated',
        intent: meta.intent,
        session: sessionOutcome.session,
        context: {
          kind: 'cookie-session',
          transport: meta.plan.session === 'primary-cookie'
            ? 'primary-cookie'
            : 'embed-cookie',
          authorizationClass: 'full-session',
        },
      });
    } catch (error) {
      if (!flow.isActive() || flow.signal.aborted || isAbortError(error)) return;
      flow.fail(unexpectedFailure('session-confirmation'));
    }
  }

  async #waitForEmbedSession(attempt: PopupAttempt): Promise<void> {
    let popupClosedAt: number | undefined;
    let delayMs = EMBED_AUTH_RESULT_POLL_INITIAL_DELAY_MS;
    try {
      while (attempt.flow.isActive() && !attempt.resultAccepted) {
        await this.#ports.clock.delay(delayMs, attempt.flow.signal);
        if (!attempt.flow.isActive() || attempt.resultAccepted) return;
        const popupClosed = attempt.popup !== null
          && this.#ports.navigation.isPopupClosed(attempt.popup);
        if (attempt.popup !== null && !popupClosed) continue;
        if (popupClosed) popupClosedAt ??= this.#ports.clock.now();

        const storageAccess = await attempt.storageAccess;
        if (!attempt.flow.isActive() || attempt.resultAccepted) return;
        let sessionOutcome: SessionLoadOutcome | undefined;
        const resolved = storageAccess?.granted
          ? await this.#ensurePrimarySessionAdopted(attempt)
          : (
              (sessionOutcome = await this.#loadSession({ force: true }))
                .kind === 'authenticated'
            );
        if (!attempt.flow.isActive() || attempt.resultAccepted) return;
        if (resolved) {
          this.#acceptAuthResult(attempt, {
            type: AUTH_POPUP_MESSAGE_TYPE,
            ok: true,
            surface: 'embed',
          }, { embedSessionReady: true });
          return;
        }
        if (sessionOutcome?.kind === 'failure') {
          attempt.flow.fail(sessionOutcome.failure);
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
    } catch (error) {
      if (!attempt.flow.isActive() || attempt.flow.signal.aborted || isAbortError(error)) return;
      attempt.flow.fail(unexpectedFailure('result-poll'));
    }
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

  async #ensurePrimarySessionAdopted(attempt: PopupAttempt): Promise<boolean> {
    await attempt.primarySessionProbe;
    const adoption = await this.#adoptPrimarySession();
    return adoption.fallbackSynchronized && adoption.sessionReady;
  }

  #adoptPrimarySession(): Promise<PrimarySessionAdoption> {
    if (this.#primarySessionAdoption) return this.#primarySessionAdoption;
    const controller = new AbortController();
    this.#primarySessionAdoptionController = controller;
    const adoption = (async (): Promise<PrimarySessionAdoption> => {
      try {
        const visibleSession = await this.#ports.http.readSession(controller.signal);
        if (
          visibleSession.kind !== 'success'
          || !visibleSession.value.authenticated
        ) {
          return { fallbackSynchronized: false, sessionReady: false };
        }
        const synchronized = await this.#ports.http.synchronizeEmbedFallback(
          controller.signal,
        );
        const session = await this.#reloadSession({ signal: controller.signal });
        return {
          fallbackSynchronized: synchronized.kind === 'success',
          sessionReady: synchronized.kind === 'success' && session.kind === 'authenticated',
        };
      } catch {
        return { fallbackSynchronized: false, sessionReady: false };
      }
    })().finally(() => {
      if (this.#primarySessionAdoption === adoption) {
        this.#primarySessionAdoption = undefined;
        this.#primarySessionAdoptionController = undefined;
      }
    });
    this.#primarySessionAdoption = adoption;
    return adoption;
  }

  async #reloadVisibleSession(): Promise<void> {
    if (!this.#session) return;
    await this.#reloadSession();
  }

  #discoverStorageAccess(): void {
    void this.#ports.storageAccess.query().then((granted) => {
      if (this.#started && this.#isEmbeddedSurface() && granted) {
        void this.#adoptPrimarySession();
      }
    }).catch(() => undefined);
  }

  #isEmbeddedSurface(): boolean {
    return this.#surface === 'wiki-iframe'
      || this.#surface === 'tauri-wiki-iframe'
      || this.#surface === 'workshop-tavern-iframe';
  }

  #isTopLevelSurface(surface: AuthSurface): boolean {
    return surface === 'wiki-top-level' || surface === 'workshop-top-level';
  }

  #preferredTopLevelNavigation(surface: AuthSurface): 'popup' | 'redirect' {
    return this.#isTopLevelSurface(surface) && this.#ports.navigation.prefersRedirect()
      ? 'redirect'
      : 'popup';
  }

  #resolveReturnTo(surface: AuthSurface, requested: string | undefined): string | null {
    const normalized = normalizeAuthReturnTo(
      requested ?? this.#ports.navigation.currentReturnTo(),
    );
    if (!normalized) return null;
    if (surface !== 'workshop-top-level' && surface !== 'workshop-tavern-iframe') {
      return normalized;
    }
    const pathname = new URL(normalized, 'https://workshop.daoyuan.invalid').pathname;
    return pathname === '/workshop' || pathname.startsWith('/workshop/')
      ? normalized
      : null;
  }

  #loadSession(options: SessionLoadOptions = {}): Promise<SessionLoadOutcome> {
    const {
      force = false,
      signal,
      requireFreshResponse = false,
    } = options;
    if (!force && this.#session) {
      return Promise.resolve({ kind: 'authenticated', session: this.#session });
    }
    if (!requireFreshResponse && this.#loadPromise) return this.#loadPromise;
    const generation = this.#sessionRequestGeneration;
    this.#setSessionStatus('loading');
    const request = this.#ports.http.readSession(signal).then(async (
      result,
    ): Promise<SessionLoadOutcome> => {
      if (generation !== this.#sessionRequestGeneration) {
        return !requireFreshResponse && this.#session
          ? { kind: 'authenticated', session: this.#session }
          : { kind: 'superseded' };
      }
      if (result.kind === 'failure') {
        this.#setSessionStatus('error');
        return result;
      }
      if (result.value.authenticated) {
        await this.#applySession(result.value);
        return { kind: 'authenticated', session: result.value };
      }
      await this.#applySession(result.value);
      return { kind: 'unauthenticated', reason: result.value.reason };
    }).catch((error: unknown): SessionLoadOutcome => {
      if (!signal?.aborted && !isAbortError(error)) throw error;
      if (generation === this.#sessionRequestGeneration) {
        this.#setSessionStatus(this.#session ? 'authenticated' : 'unauthenticated');
      }
      return { kind: 'superseded' };
    }).finally(() => {
      if (this.#loadPromise === request) this.#loadPromise = undefined;
    });
    if (!requireFreshResponse) this.#loadPromise = request;
    return request;
  }

  #reloadSession(
    options: Omit<SessionLoadOptions, 'force'> = {},
  ): Promise<SessionLoadOutcome> {
    this.#invalidateSessionRequest();
    return this.#loadSession({ ...options, force: true });
  }

  #invalidateSessionRequest(): void {
    this.#sessionRequestGeneration += 1;
    this.#loadPromise = undefined;
  }

  async #applySession(response: AuthSessionResponse): Promise<void> {
    if (response.authenticated) {
      const persistent = await this.#refreshPersistentDpopState();
      if ('kind' in persistent) {
        this.#dropDpopMemory();
      } else if (persistent.credential) {
        const cleared = await this.#ports.dpopStorage.clear(persistent.generation);
        if (cleared.kind === 'failure') {
          this.#rejectPersistentDpopGeneration(persistent.generation);
        } else {
          this.#adoptPersistentDpopState(cleared.state);
          if (cleared.kind === 'committed') {
            this.#ports.sessionBroadcast.broadcast();
          }
        }
      }
    }
    this.#session = response.authenticated ? response : undefined;
    if (response.authenticated) this.#consumerCredentials.clear();
    this.#snapshot = {
      status: response.authenticated ? 'authenticated' : 'unauthenticated',
      ...(response.authenticated ? { session: response } : {}),
      sessionRevision: this.#snapshot.sessionRevision + 1,
      consumerAuthorizations: this.#currentConsumerAuthorizations(),
      flow: this.#snapshot.flow,
    };
    if (
      response.authenticated
      && (this.#preparedEmbedConsumerLogin || this.#consumerLoginPreparation)
    ) {
      this.#invalidateConsumerLoginPreparation();
    }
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
    if (outcome.kind === 'authenticated') {
      return {
        kind: 'authorized',
        context: {
          kind: 'cookie-session',
          transport: this.#isEmbeddedSurface() ? 'embed-cookie' : 'primary-cookie',
          authorizationClass: 'full-session',
        },
      };
    }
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
    this.#snapshot = {
      ...this.#snapshot,
      consumerAuthorizations: this.#currentConsumerAuthorizations(),
    };
    this.#emitSnapshot();
  }

  #storageFailure(): AuthAdapterFailure {
    return {
      kind: 'terminal',
      stage: 'credential-storage',
      reason: 'storage-unavailable',
    };
  }

  #refreshPersistentDpopState(): Promise<
    AuthDpopPersistentState | AuthAdapterFailure
  > {
    if (this.#persistentDpopRead) return this.#persistentDpopRead;
    const request = this.#ports.dpopStorage.read().then((result) => {
      if (result.kind === 'failure') return this.#storageFailure();
      return this.#adoptPersistentDpopState(result.state);
    }).catch(() => this.#storageFailure()).finally(() => {
      if (this.#persistentDpopRead === request) this.#persistentDpopRead = undefined;
    });
    this.#persistentDpopRead = request;
    return request;
  }

  #adoptPersistentDpopState(
    state: AuthDpopPersistentState,
  ): AuthDpopPersistentState {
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
    const preparedConsumerPolicyId = this.#preparedEmbedConsumerLogin?.consumerPolicyId
      ?? this.#consumerLoginPreparation?.consumerPolicyId;
    if (changed) this.#syncConsumerAuthorizations();
    if (
      changed
      && preparedConsumerPolicyId
      && this.#persistentDpopMetadata?.consumerPolicyIds.includes(
        preparedConsumerPolicyId,
      )
    ) {
      this.#invalidateConsumerLoginPreparation();
    }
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
    const state = this.#persistentDpopState;
    const metadata = this.#persistentDpopMetadata;
    if (
      !state?.credential
      || !metadata
      || metadata.expiresAt * 1_000 <= this.#ports.clock.now()
      || !metadata.consumerPolicyIds.includes(consumerPolicyId)
    ) return undefined;
    return Object.freeze({
      consumerPolicyId,
      authorizationId: state.generation,
      expiresAt: new Date(metadata.expiresAt * 1_000).toISOString(),
    });
  }

  #tokenExchangeErrorResponse(
    error: Parameters<typeof encodeDpopTokenExchangeError>[0]['error'],
    status: number,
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
      status,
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
    const exchange = this.#runDpopAccessTokenExchange(consumerPolicyId)
      .finally(() => {
        if (this.#consumerExchangePromises.get(consumerPolicyId) === exchange) {
          this.#consumerExchangePromises.delete(consumerPolicyId);
        }
      });
    this.#consumerExchangePromises.set(consumerPolicyId, exchange);
    return exchange;
  }

  async #runDpopAccessTokenExchange(
    consumerPolicyId: ConsumerPolicyId,
  ): Promise<DpopExchangeOutcome> {
    const persistent = await this.#refreshPersistentDpopState();
    if ('kind' in persistent) {
      return {
        kind: 'response',
        response: this.#tokenExchangeErrorResponse('service-unavailable', 503),
      };
    }
    const metadata = this.#persistentDpopMetadata;
    if (!persistent.credential || !metadata) {
      return {
        kind: 'response',
        response: this.#tokenExchangeErrorResponse('reauth-required', 401),
      };
    }
    if (!metadata.consumerPolicyIds.includes(consumerPolicyId)) {
      return {
        kind: 'response',
        response: this.#tokenExchangeErrorResponse('consumer-not-authorized', 403),
      };
    }
    const generation = persistent.generation;
    const key: AuthDpopKeyHandle = Object.freeze({
      privateKey: persistent.credential.privateKey,
      publicJwk: persistent.credential.publicJwk,
    });
    const exchangeUrl = new URL(
      '/api/auth/dpop/token',
      this.#ports.navigation.currentOrigin(),
    ).toString();

    for (let proofAttempt = 0; proofAttempt < 2; proofAttempt += 1) {
      const proof = await this.#ports.dpop.createProof(key, {
        method: 'POST',
        url: exchangeUrl,
      });
      if (proof.kind === 'failure') {
        return {
          kind: 'response',
          response: this.#tokenExchangeErrorResponse('service-unavailable', 503),
        };
      }
      const exchanged = await this.#ports.http.exchangeDpopToken({
        grant: persistent.credential.grant,
        consumerPolicyId,
      }, proof.value);
      const latest = await this.#refreshPersistentDpopState();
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
          || expiresAt > now + 301_000
        ) {
          return {
            kind: 'response',
            response: this.#tokenExchangeErrorResponse('service-unavailable', 503),
          };
        }
        const credential = Object.freeze({
          accessToken: exchanged.value.accessToken,
          expiresAt,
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
        && exchanged.status === 401
        && exchanged.error === 'reauth-required'
      ) {
        const cleared = await this.#ports.dpopStorage.clear(generation);
        if (cleared.kind === 'failure') {
          this.#rejectPersistentDpopGeneration(generation);
          return {
            kind: 'response',
            response: this.#tokenExchangeErrorResponse('service-unavailable', 503),
          };
        }
        this.#adoptPersistentDpopState(cleared.state);
        if (cleared.kind === 'committed') this.#ports.sessionBroadcast.broadcast();
        if (cleared.kind === 'superseded') {
          return { kind: 'response', response: new Response(null, { status: 409 }) };
        }
      }
      if (exchanged.kind === 'error') {
        return {
          kind: 'response',
          response: this.#tokenExchangeErrorResponse(
            exchanged.error,
            exchanged.status,
            exchanged.retryAfterSeconds,
          ),
        };
      }
      return {
        kind: 'response',
        response: this.#tokenExchangeErrorResponse('service-unavailable', 503),
      };
    }
    return {
      kind: 'response',
      response: this.#tokenExchangeErrorResponse('invalid-dpop-proof', 400),
    };
  }

  async #sendDpopConsumerRequest(
    credential: DpopAccessCredential,
    url: URL,
    init: RequestInit,
  ): Promise<Response> {
    if (credential.generation !== this.#persistentDpopState?.generation) {
      return new Response(null, { status: 409 });
    }
    const proof = await this.#ports.dpop.createProof(credential.key, {
      accessToken: credential.accessToken,
      method: init.method ?? 'GET',
      url: url.toString(),
    });
    if (proof.kind === 'failure') return new Response(null, { status: 503 });
    if (credential.generation !== this.#persistentDpopState?.generation) {
      return new Response(null, { status: 409 });
    }
    const headers = new Headers(init.headers);
    headers.set('Authorization', `DPoP ${credential.accessToken}`);
    headers.set('DPoP', proof.value);
    return this.#ports.dpop.request(url.toString(), {
      ...init,
      credentials: 'omit',
      redirect: 'error',
      headers,
    });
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

  #emitLoginResult(result: BrowserAuthLoginResult): void {
    for (const listener of this.#loginResultListeners) listener(result);
  }
}

export function createBrowserAuthFacade(
  options: BrowserAuthFacadeOptions,
): BrowserAuthFacade {
  return new DefaultBrowserAuthFacade(options);
}
