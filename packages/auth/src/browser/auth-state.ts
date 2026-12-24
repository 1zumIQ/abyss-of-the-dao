import { reportDefect } from '@daoyuan/effect-kit/defect';
import type { AuthSessionResponse } from '@daoyuan/auth/contracts';

import type {
  AuthAdapterFailure,
  AuthenticatedSession,
  BrowserAuthSnapshot,
} from './types';

/**
 * The one published snapshot of a browser Auth facade and its failure
 * reports. Session, grants and login each publish their own part of it.
 */
export class BrowserAuthState {
  #snapshot: BrowserAuthSnapshot = {
    status: 'unknown',
    sessionRevision: 0,
    consumerAuthorizations: [],
    flow: { generation: 0, phase: 'idle' },
  };
  readonly #listeners = new Set<() => void>();
  readonly #sessionListeners = new Set<(session: AuthenticatedSession | undefined) => void>();
  readonly #onFailure: ((failure: AuthAdapterFailure) => void) | undefined;
  /** Failures already given to the reporter: a login can end with one a session read reported. */
  readonly #notifiedFailures = new WeakSet<AuthAdapterFailure>();
  /** A broken reporter throws on every failure, so the facade reports it once. */
  #reporterDefectReported = false;

  constructor(onFailure?: (failure: AuthAdapterFailure) => void) {
    this.#onFailure = onFailure;
  }

  get snapshot(): BrowserAuthSnapshot {
    return this.#snapshot;
  }

  get session(): AuthenticatedSession | undefined {
    return this.#snapshot.session;
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  subscribeSessionChanges(listener: (session: AuthenticatedSession | undefined) => void): () => void {
    this.#sessionListeners.add(listener);
    return () => this.#sessionListeners.delete(listener);
  }

  commitSession(
    response: AuthSessionResponse,
    consumerAuthorizations: BrowserAuthSnapshot['consumerAuthorizations'],
  ): void {
    this.#snapshot = {
      status: response.authenticated ? 'authenticated' : 'unauthenticated',
      ...(response.authenticated ? { session: response } : {}),
      sessionRevision: this.#snapshot.sessionRevision + 1,
      consumerAuthorizations,
      flow: this.#snapshot.flow,
    };
    for (const listener of this.#sessionListeners) listener(this.session);
    this.#emit();
  }

  publish(change: Partial<Pick<BrowserAuthSnapshot, 'status' | 'consumerAuthorizations' | 'flow'>>): void {
    this.#snapshot = { ...this.#snapshot, ...change };
    this.#emit();
  }

  notifyFailure(failure: AuthAdapterFailure): void {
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

  #emit(): void {
    for (const listener of this.#listeners) listener();
  }
}
