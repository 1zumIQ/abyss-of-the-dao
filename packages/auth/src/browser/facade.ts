import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as FiberHandle from 'effect/FiberHandle';
import * as Scope from 'effect/Scope';

import type { ConsumerPolicyId } from '@daoyuan/auth/contracts';
import { portStep } from '@daoyuan/effect-kit/ports';
import { fork, liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

import { BrowserAuthState } from './auth-state';
import { ConsumerAuthorization } from './consumer-authorization';
import { createDefaultBrowserAuthPorts } from './default-adapters';
import { DpopGrants } from './dpop-grants';
import { presentAuthFailure } from './failure-presenter';
import { BrowserAuthLogin, type BrowserAuthLoginOptions } from './login';
import { isEmbeddedAuthSurface } from './policy';
import type { BrowserAuthPorts } from './ports';
import { BrowserAuthSession, type SessionLoadOutcome } from './session';
import type {
  AuthAdapterFailure,
  AuthSurface,
  AuthenticatedSession,
  BrowserAuthConsumerResult,
  BrowserAuthLoginIntent,
  BrowserAuthLoginResult,
  BrowserAuthLogoutResult,
  BrowserAuthSessionResult,
  BrowserAuthSnapshot,
} from './types';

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
  /**
   * Prepares the link that `startLogin` with the same arguments then opens in
   * its own click. Call it once the user has accepted the terms, and
   * `cancelLogin` when they withdraw that; a page that gains nothing ignores it.
   */
  prepareLogin(intent: BrowserAuthLoginIntent, options?: BrowserAuthLoginOptions): void;
  startLogin(intent: BrowserAuthLoginIntent, options?: BrowserAuthLoginOptions): void;
  fetchConsumer(
    consumerPolicyId: ConsumerPolicyId,
    input: string | URL,
    init?: RequestInit,
  ): Promise<Response>;
  /** Resumes a sign-in that waits for a click; call it inside that click. */
  continueLogin(): void;
  cancelLogin(): void;
  openTopLevelWorkshop(returnTo: string): boolean;
  expireSession(): void;
  logout(): Promise<BrowserAuthLogoutResult>;
}>;

function publicSessionResult(
  read: () => Promise<SessionLoadOutcome>,
): Promise<BrowserAuthSessionResult> {
  return runPromise(Effect.map(portStep(read), (outcome): BrowserAuthSessionResult => (
    outcome.kind === 'failure'
      ? { ...outcome, presentation: presentAuthFailure(outcome.failure) }
      : outcome
  )));
}

/**
 * The browser's Auth API. It owns the lifetime and the order in which the
 * three responsibilities replace each other: the session this page reads, the
 * scoped consumer authorization, and the login that establishes either.
 */
export function createBrowserAuthFacade(options: BrowserAuthFacadeOptions): BrowserAuthFacade {
  const runner = options.runner ?? liveRunner;
  const ports = options.ports ?? createDefaultBrowserAuthPorts({
    sessionFallbackPath: options.sessionFallbackPath,
    runner: options.runner,
  });
  const state = new BrowserAuthState(options.onFailure);
  const grants = new DpopGrants(ports, state);
  const session = new BrowserAuthSession({ ports, runner, state, grants });
  const consumers = new ConsumerAuthorization({ ports, runner, state, grants, session });
  const login = new BrowserAuthLogin({ ports, runner, state, grants, session });
  let { surface } = options;
  /** What one `start` holds until `stop`: its subscriptions and the deferred restore of a redirect result. */
  let run: Readonly<{ scope: Scope.Closeable; unsubscribe: readonly (() => void)[] }> | undefined;

  function adoptGrantedStorageAccess(): void {
    if (run && (options.adoptGrantedStorageAccessOnStart ?? true) && isEmbeddedAuthSurface(surface)) {
      session.adoptGrantedAccess();
    }
  }

  return {
    start() {
      if (run) return;
      session.begin();
      const scope = runner.runSync(Scope.make());
      const restore = runner.runSync(Scope.provide(FiberHandle.make(), scope));
      run = {
        scope,
        unsubscribe: [
          ports.sessionBroadcast.subscribe(() => {
            session.reloadAmbient();
            void grants.refresh();
          }),
          ports.externalBrowser.subscribeCapability(() => undefined),
          ports.lifecycle.subscribeVisible(() => {
            if (!ports.lifecycle.isVisible()) return;
            void grants.refresh();
            session.refreshVisible(isEmbeddedAuthSurface(surface));
          }),
        ],
      };
      void grants.refresh();
      adoptGrantedStorageAccess();
      const restored = ports.navigation.readStoredRedirectResult();
      if (restored) {
        // Runs after `start` returns, so subscribers see the restored flow begin.
        FiberHandle.setUnsafe(restore, fork(
          Effect.andThen(Effect.yieldNow, Effect.sync(() => login.restore(restored))),
          { runner },
        ));
      }
    },
    stop() {
      if (!run) return;
      const { scope, unsubscribe } = run;
      run = undefined;
      fork(Scope.close(scope, Exit.void), { runner });
      for (const stopListening of unsubscribe) stopListening();
      session.end('Auth facade disposed');
      consumers.invalidate();
      login.cancel('disposed');
      session.abortLogout('Auth facade disposed');
      grants.drop();
    },
    setSurface(next) {
      if (next === surface) return;
      session.end('Auth surface replaced');
      session.begin();
      consumers.invalidate();
      login.cancel('replaced');
      grants.dropAccess();
      surface = next;
      adoptGrantedStorageAccess();
    },
    subscribe: (listener) => state.subscribe(listener),
    subscribeSessionChanges: (listener) => state.subscribeSessionChanges(listener),
    subscribeLoginResults: (listener) => login.subscribeResults(listener),
    getSnapshot: () => state.snapshot,
    loadSession: ({ force = false } = {}) => publicSessionResult(() => (force ? session.reload() : session.load())),
    requireSession: () => publicSessionResult(() => {
      // Withdraws an expired session first, so the load reads the server again.
      session.hasValid();
      return session.load();
    }),
    requireConsumer: (consumerPolicyId) => consumers.require(surface, consumerPolicyId),
    prepareLogin: (intent, loginOptions) => login.prepare(surface, intent, loginOptions),
    startLogin(intent, loginOptions) {
      // A second click on an embed prompt keeps the attempt the first one
      // started. Through a host it starts over, which opens the browser again.
      if (loginOptions?.consumerPolicyId && surface === 'wiki-iframe' && login.navigation === 'new-tab') return;
      consumers.invalidate();
      login.start(surface, intent, loginOptions);
    },
    fetchConsumer: (consumerPolicyId, input, init) => consumers.fetch(consumerPolicyId, input, init),
    continueLogin: () => login.continue(),
    cancelLogin() {
      consumers.invalidate();
      login.cancel('dismissed');
    },
    openTopLevelWorkshop: (returnTo) => surface === 'workshop-tavern-iframe'
      && ports.externalBrowser.openWorkshop(returnTo),
    expireSession() {
      consumers.invalidate();
      session.expire();
    },
    logout() {
      consumers.invalidate();
      login.cancel('replaced');
      return session.logout();
    },
  };
}
