import * as Effect from 'effect/Effect';

import type { AuthSessionResponse, AuthSessionUnauthenticatedReason } from '@daoyuan/auth/contracts';
import { reportDefect } from '@daoyuan/effect-kit/defect';
import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { fork, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

import type { BrowserAuthState } from './auth-state';
import type { DpopGrants } from './dpop-grants';
import { presentAuthFailure } from './failure-presenter';
import { isAbortError, unexpectedFailure } from './failures';
import type { BrowserAuthPorts } from './ports';
import type {
  AuthAdapterFailure,
  AuthenticatedSession,
  AuthKnownSession,
  BrowserAuthLogoutResult,
} from './types';

export type SessionLoadOutcome =
  | Readonly<{ kind: 'authenticated'; session: AuthenticatedSession }>
  | Readonly<{ kind: 'unauthenticated'; reason: AuthSessionUnauthenticatedReason }>
  | Readonly<{ kind: 'failure'; failure: AuthAdapterFailure }>
  | Readonly<{ kind: 'superseded' }>;

type SessionLoadOptions = Readonly<{
  force?: boolean;
  signal?: AbortSignal;
  requireFreshResponse?: boolean;
}>;

/** How close together the visibilitychange and focus events of one return to the page arrive. */
const RETURN_EVENTS_WINDOW_MS = 1_000;

/** Why a session read that found nobody signed in, or lost to a newer one, ends a sign-in. */
export function sessionFailure(outcome: Exclude<SessionLoadOutcome, { kind: 'authenticated' }>) {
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

/**
 * The Cookie session this document can read: its reads, the adoption of a
 * primary Cookie that Storage Access opened, the embed fallback written from
 * it, and logout.
 */
export class BrowserAuthSession {
  readonly #ports: BrowserAuthPorts;
  readonly #runner: EffectRunner;
  readonly #state: BrowserAuthState;
  readonly #grants: DpopGrants;
  #lifetime = new AbortController();
  #requestGeneration = 0;
  #loadPromise: Promise<SessionLoadOutcome> | undefined;
  #ambientRead: Readonly<{ controller: AbortController; startedAt: number }> | undefined;
  /**
   * The last session read failed transiently with no session known, as a
   * startup read can when the connection drops. The page reads again when it
   * returns visible; any committed read clears it.
   */
  #retryWhenVisible = false;
  // Fresh reads can run alongside #loadPromise and own the visible status.
  #loadingOwner: object | undefined;
  #adoption: Readonly<{ outcome: Promise<SessionLoadOutcome>; controller: AbortController }> | undefined;
  #logoutController: AbortController | undefined;

  constructor(options: Readonly<{
    ports: BrowserAuthPorts;
    runner: EffectRunner;
    state: BrowserAuthState;
    grants: DpopGrants;
  }>) {
    this.#ports = options.ports;
    this.#runner = options.runner;
    this.#state = options.state;
    this.#grants = options.grants;
  }

  /** Aborts when the facade stops or its surface changes. */
  get lifetime(): AbortSignal {
    return this.#lifetime.signal;
  }

  begin(): void {
    if (this.#lifetime.signal.aborted) this.#lifetime = new AbortController();
  }

  /** Ends every read and adoption; nothing reads again before the next `begin`. */
  end(reason: string): void {
    const aborted = new DOMException(reason, 'AbortError');
    this.#lifetime.abort(aborted);
    this.#invalidateRequest();
    this.#adoption?.controller.abort(aborted);
    this.#adoption = undefined;
  }

  abortLogout(reason: string): void {
    this.#logoutController?.abort(new DOMException(reason, 'AbortError'));
    this.#logoutController = undefined;
  }

  load(options: SessionLoadOptions = {}): Promise<SessionLoadOutcome> {
    const {
      force = false,
      signal = this.#lifetime.signal,
      requireFreshResponse = false,
    } = options;
    if (signal.aborted) return Promise.resolve({ kind: 'superseded' });
    if (!force && this.#state.session) {
      return Promise.resolve({ kind: 'authenticated', session: this.#state.session });
    }
    if (!requireFreshResponse && this.#loadPromise) return this.#loadPromise;
    const generation = this.#requestGeneration;
    const previousStatus = this.#state.snapshot.status;
    const loadingOwner = {};
    this.#loadingOwner = loadingOwner;
    this.#state.publish({ status: 'loading' });
    const reading = this.#ports.http.readSession(signal);
    const load: Effect.Effect<SessionLoadOutcome, unknown> = Effect.gen({ self: this }, function* () {
      const result = yield* awaitPort(reading);
      if (signal.aborted) return { kind: 'superseded' };
      if (generation !== this.#requestGeneration) {
        if (!requireFreshResponse) {
          return this.#state.session
            ? { kind: 'authenticated', session: this.#state.session }
            : { kind: 'superseded' };
        }
        return yield* portStep(() => this.#supersededConfirmation(
          result.kind === 'success' && result.value.authenticated ? result.value : undefined,
        ));
      }
      if (result.kind === 'failure') {
        const failure = this.#withKnownSession(result.failure);
        this.#retryWhenVisible = !this.#state.session && failure.kind === 'retryable';
        this.#state.notifyFailure(failure);
        this.#state.publish({ status: 'error' });
        return { kind: 'failure', failure };
      }
      const confirmed = result.value;
      if (confirmed.authenticated) {
        if (!(yield* portStep(() => this.#apply(confirmed, generation, signal)))) {
          if (signal.aborted) return { kind: 'superseded' };
          return requireFreshResponse ? (yield* portStep(() => this.#supersededConfirmation(confirmed))) : { kind: 'superseded' };
        }
        return { kind: 'authenticated', session: confirmed };
      }
      if (!(yield* portStep(() => this.#apply(result.value, generation, signal)))) return { kind: 'superseded' };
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
        if (this.#loadingOwner === loadingOwner) this.#loadingOwner = undefined;
      })),
    ));
    const restoreAbortedLoad = () => {
      if (this.#loadPromise === request) this.#loadPromise = undefined;
      if (
        generation === this.#requestGeneration
        && this.#loadingOwner === loadingOwner
        && this.#state.snapshot.status === 'loading'
      ) {
        this.#state.publish({ status: this.#state.session ? 'authenticated'
          : previousStatus === 'unauthenticated' ? 'unauthenticated' : 'error' });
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
    const sessionBefore: AuthKnownSession = this.#state.snapshot.sessionRevision === 0 ? 'unknown'
      : this.#state.session === undefined ? 'anonymous' : 'authenticated';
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
      return this.#state.session?.sessionKey === confirmed.sessionKey
        ? { kind: 'authenticated', session: this.#state.session }
        : { kind: 'superseded' };
    }));
  }

  /** Reads the server again, replacing any older read. */
  reload(
    options: Omit<SessionLoadOptions, 'force'> = {},
  ): Promise<SessionLoadOutcome> {
    this.#invalidateRequest();
    return this.load({ ...options, force: true });
  }

  #invalidateRequest(): void {
    this.#ambientRead?.controller.abort(new DOMException('Session refresh replaced', 'AbortError'));
    this.#ambientRead = undefined;
    this.#requestGeneration += 1;
    this.#loadPromise = undefined;
  }

  /** Whether the shown session has not expired; one that has is withdrawn. */
  hasValid(): boolean {
    const { session } = this.#state;
    if (!session) return false;
    const expiresAt = Date.parse(session.expiresAt);
    if (Number.isFinite(expiresAt) && expiresAt > this.#ports.clock.now()) return true;
    this.#invalidateRequest();
    void this.#apply({ authenticated: false, reason: 'session-invalid' });
    return false;
  }

  /**
   * Reads the session a granted Storage Access request opened, writes it to
   * the partitioned embed fallback, and confirms it with one more read. The
   * fallback lets a later document of this embed read the session before any
   * gesture.
   */
  adoptPrimary(signal?: AbortSignal): Promise<SessionLoadOutcome> {
    const previous = this.#adoption?.outcome;
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (signal?.aborted) abort();
    signal?.addEventListener('abort', abort, { once: true });
    const readFresh = () => this.reload({ signal: controller.signal, requireFreshResponse: true });
    const outcome: Promise<SessionLoadOutcome> = runPromise(Effect.gen({ self: this }, function* (): Effect.gen.Return<SessionLoadOutcome, unknown> {
      // OAuth may replace the primary Cookie while an older fallback write is
      // pending. Read only after that write completes, so it cannot land last.
      yield* awaitPort(previous);
      if (controller.signal.aborted) return { kind: 'superseded' };
      const visible = yield* portStep(readFresh);
      if (visible.kind !== 'authenticated') return visible;
      const synchronized = yield* portStep(() => this.#ports.http.synchronizeEmbedFallback(controller.signal));
      if (controller.signal.aborted) return { kind: 'superseded' };
      return synchronized.kind === 'failure' ? synchronized : yield* portStep(readFresh);
    }).pipe(
      failWithRecordedDefects,
      Effect.catch((error) => Effect.succeed<SessionLoadOutcome>(controller.signal.aborted || isAbortError(error)
        ? { kind: 'superseded' }
        : { kind: 'failure', failure: unexpectedFailure('session-confirmation', error) })),
      // The wait above always suspends, so this runs after `#adoption` is assigned.
      Effect.ensuring(Effect.sync(() => {
        signal?.removeEventListener('abort', abort);
        if (this.#adoption?.controller === controller) this.#adoption = undefined;
      })),
    ));
    this.#adoption = { outcome, controller };
    return outcome;
  }

  /** Adopts the primary session on startup when the browser already granted Storage Access. */
  adoptGrantedAccess(): void {
    const lifetime = this.#lifetime.signal;
    fork(portStep(() => this.#ports.storageAccess.query()).pipe(
      Effect.andThen((granted) => Effect.gen({ self: this }, function* () {
        if (lifetime.aborted || !granted) return;
        // Nobody waits for this adoption, so its failure is reported here.
        const adopted = yield* portStep(() => this.adoptPrimary());
        if (adopted.kind === 'failure') this.#state.notifyFailure(adopted.failure);
      })),
      Effect.catch((error) => Effect.sync(() => {
        // The port resolves false when the browser refuses access, so a
        // rejection is a defect; discovery stays best-effort for the page.
        reportDefect(new Error('Browser Auth Storage Access discovery failed', { cause: error }));
      })),
    ), { runner: this.#runner });
  }

  /** Reads again when a visible page may show an outdated or unread session. */
  refreshVisible(embedded: boolean): void {
    // Logout confirms the session itself; a read now would supersede it
    // and could commit the Cookie it is deleting.
    if (this.#logoutController) return;
    // One return raises visibilitychange and then focus; the first read serves
    // both. The read has no deadline of its own, so a later return replaces one
    // that may have stalled.
    if (this.#ambientRead && this.#ports.clock.now() - this.#ambientRead.startedAt < RETURN_EVENTS_WINDOW_MS) return;
    // A failed read left nothing to show, on any surface: try again.
    const unread = this.#retryWhenVisible && this.#state.snapshot.status === 'error';
    if (unread || (embedded && this.#state.session)) this.reloadAmbient();
  }

  reloadAmbient(): void {
    this.#invalidateRequest();
    const controller = new AbortController();
    this.#ambientRead = { controller, startedAt: this.#ports.clock.now() };
    const request = this.load({ force: true, signal: controller.signal });
    fork(awaitPort(request).pipe(Effect.ensuring(Effect.sync(() => {
      if (this.#ambientRead?.controller === controller) this.#ambientRead = undefined;
    }))), { runner: this.#runner });
  }

  logout(): Promise<BrowserAuthLogoutResult> {
    return runPromise(Effect.gen({ self: this }, function* () {
      // A passive adoption must neither write its fallback Cookie nor commit its read over this logout.
      this.#adoption?.controller.abort(new DOMException('Logout replaced adoption', 'AbortError'));
      this.#invalidateRequest();
      const generation = this.#requestGeneration;
      this.abortLogout('Logout replaced');
      const controller = new AbortController();
      this.#logoutController = controller;
      const isCurrent = () => !controller.signal.aborted
        && this.#logoutController === controller
        && generation === this.#requestGeneration;
      const failed = (failure: AuthAdapterFailure): BrowserAuthLogoutResult => {
        this.#state.notifyFailure(failure);
        return {
          kind: 'failure',
          failure,
          presentation: presentAuthFailure(failure, { operation: 'logout' }),
        };
      };
      const superseded = (): BrowserAuthLogoutResult => failed({
        kind: 'terminal', stage: 'session-confirmation', reason: 'session-superseded',
      });
      return yield* Effect.gen({ self: this }, function* () {
        const notRevoked = yield* this.#grants.revoke(isCurrent);
        if (!isCurrent()) return superseded();
        if (notRevoked) return failed(notRevoked);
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
        this.#invalidateRequest();
        this.#commit(confirmation.value);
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

  #apply(
    response: AuthSessionResponse,
    generation = this.#requestGeneration,
    signal?: AbortSignal,
  ): Promise<boolean> {
    return runPromise(Effect.gen({ self: this }, function* () {
      const isCurrent = () => !signal?.aborted && generation === this.#requestGeneration;
      if (response.authenticated) yield* this.#grants.replaceWithSession(isCurrent);
      if (!isCurrent()) return false;
      this.#commit(response);
      return true;
    }));
  }

  #commit(response: AuthSessionResponse): void {
    this.#retryWhenVisible = false;
    if (response.authenticated) this.#grants.dropAccess();
    this.#state.commitSession(response, this.#grants.authorizations());
  }

  /** Withdraws a session the server refused, without a request. */
  expire(): void {
    this.#invalidateRequest();
    this.#grants.dropAccess();
    void this.#apply({ authenticated: false, reason: 'unknown' });
  }
}
