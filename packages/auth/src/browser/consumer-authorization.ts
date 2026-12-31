import * as Effect from 'effect/Effect';

import {
  isDpopConsumerRequest,
  type ConsumerPolicyId,
} from '@daoyuan/auth/contracts';
import { portStep } from '@daoyuan/effect-kit/ports';
import { fork, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

import type { BrowserAuthState } from './auth-state';
import { tokenExchangeErrorResponse, type DpopAccessCredential, type DpopGrants } from './dpop-grants';
import { presentAuthFailure } from './failure-presenter';
import { AUTH_PREFLIGHT_TIMEOUT_MS, waitFor } from './timing';
import type { BrowserAuthPorts } from './ports';
import type { BrowserAuthSession, SessionLoadOutcome } from './session';
import type { AuthAdapterFailure, AuthSurface, BrowserAuthConsumerResult } from './types';

type ConsumerRequirement = Readonly<{
  controller: AbortController;
  generation: number;
}>;

/**
 * Whether a registered consumer may act for this browser, by its Cookie
 * session or by the scoped grant, and the requests it sends on either.
 */
export class ConsumerAuthorization {
  readonly #ports: BrowserAuthPorts;
  readonly #runner: EffectRunner;
  readonly #state: BrowserAuthState;
  readonly #grants: DpopGrants;
  readonly #session: BrowserAuthSession;
  #requirementGeneration = 0;
  #requirement: ConsumerRequirement | undefined;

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
  }

  require(
    surface: AuthSurface,
    consumerPolicyId: ConsumerPolicyId,
  ): Promise<BrowserAuthConsumerResult> {
    return runPromise(Effect.gen({ self: this }, function* () {
      if (this.#session.hasValid()) {
        return { kind: 'authorized' };
      }
      if (
        surface !== 'wiki-iframe'
        || this.#ports.externalBrowser.currentCapability() !== null
      ) {
        return yield* portStep(() => this.#resolve(consumerPolicyId));
      }

      const requirement = this.#begin();
      return yield* Effect.raceFirst(
        portStep(() => this.#resolve(consumerPolicyId, requirement)),
        portStep(() => this.#waitForDeadline(requirement)),
      ).pipe(
        Effect.ensuring(Effect.sync(() => {
          this.#finish(requirement);
        })),
      );
    }));
  }

  #resolve(
    consumerPolicyId: ConsumerPolicyId,
    requirement?: ConsumerRequirement,
  ): Promise<BrowserAuthConsumerResult> {
    return runPromise(Effect.gen({ self: this }, function* () {
      let observedSession: SessionLoadOutcome | undefined;
      if (this.#state.snapshot.status !== 'unauthenticated') {
        const session = yield* portStep(() => this.#session.load(
          requirement ? { signal: requirement.controller.signal } : undefined,
        ));
        const interrupted = this.#interruption(requirement);
        if (interrupted) return interrupted;
        observedSession = session;
        if (session.kind === 'authenticated') return this.#publicResult(session);
        if (session.kind === 'failure') return this.#publicResult(session);
      }

      // Missing optional DPoP storage must not block the normal Cookie login
      // action. Supported storage that fails remains a typed, fail-closed error.
      if (this.#ports.dpopStorage.isSupported()) {
        const persistent = yield* portStep(() => this.#grants.refresh());
        const interrupted = this.#interruption(requirement);
        if (interrupted) return interrupted;
        if ('kind' in persistent) {
          this.#state.notifyFailure(persistent);
          return this.#failure(persistent);
        }
        const authorization = this.#grants.authorization(consumerPolicyId);
        if (authorization) {
          return { kind: 'authorized', authorization };
        }
        const allowed = this.#grants.allows(consumerPolicyId);
        if (allowed !== undefined) {
          const reason = allowed ? 'reauth-required' : 'consumer-not-authorized';
          return this.#failure({ kind: 'terminal', stage: 'grant-exchange', reason });
        }
      }

      const outcome = observedSession ?? (yield* portStep(() => (requirement
        ? this.#session.reload({
            signal: requirement.controller.signal,
            requireFreshResponse: true,
          })
        : this.#session.load())));
      const sessionInterrupted = this.#interruption(requirement);
      if (sessionInterrupted) return sessionInterrupted;
      return this.#publicResult(outcome);
    }));
  }

  fetch(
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

      if (this.#session.hasValid()) {
        return yield* portStep(() => this.#ports.dpop.request(url.toString(), {
          ...requestInit,
          credentials: 'include',
        }));
      }

      if (this.#state.snapshot.status !== 'unauthenticated') {
        const session = yield* portStep(() => this.#session.load());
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

      const persistent = yield* portStep(() => this.#grants.refresh());
      if ('kind' in persistent) return new Response(null, { status: 503 });
      if (!persistent.credential) return new Response(null, { status: 401 });
      if (!this.#grants.allows(consumerPolicyId)) {
        return tokenExchangeErrorResponse('consumer-not-authorized');
      }

      const exchanged = yield* portStep(() => this.#grants.exchange(consumerPolicyId, this.#session.lifetime));
      if (exchanged.kind === 'response') return exchanged.response;
      let credential = exchanged.credential;
      let response = yield* portStep(() => this.#send(
        credential,
        url,
        requestInit,
      ));
      if (response.status !== 401) return response;
      const rejected = response;
      // Cancelling the rejected 401 body only frees the stream before the retry; the retry's response is what the caller receives.
      fork(portStep(() => rejected.body?.cancel()).pipe(Effect.ignore), { runner: this.#runner });

      this.#grants.discardAccessToken(consumerPolicyId, credential.accessToken);
      const recovery = yield* portStep(() => this.#grants.exchange(consumerPolicyId, this.#session.lifetime));
      if (recovery.kind === 'response') return recovery.response;
      credential = recovery.credential;
      response = yield* portStep(() => this.#send(
        credential,
        url,
        requestInit,
      ));
      return response;
    }));
  }

  invalidate(): void {
    this.#requirement?.controller.abort(
      new DOMException('Consumer requirement replaced', 'AbortError'),
    );
    this.#requirement = undefined;
    this.#requirementGeneration += 1;
  }

  #begin(): ConsumerRequirement {
    this.invalidate();
    const controller = new AbortController();
    const requirement = {
      controller,
      generation: this.#requirementGeneration,
    };
    this.#requirement = requirement;
    return requirement;
  }

  #finish(requirement: ConsumerRequirement): void {
    if (this.#requirement !== requirement) return;
    this.#requirement = undefined;
    requirement.controller.abort(
      new DOMException('Consumer requirement completed', 'AbortError'),
    );
  }

  #failure(
    failure: AuthAdapterFailure,
  ): Extract<BrowserAuthConsumerResult, { kind: 'failure' }> {
    return {
      kind: 'failure',
      failure,
      presentation: presentAuthFailure(failure),
    };
  }

  #interruption(
    requirement?: ConsumerRequirement,
  ): Extract<BrowserAuthConsumerResult, { kind: 'failure' | 'superseded' }>
    | undefined {
    if (!requirement) return undefined;
    if (requirement.generation !== this.#requirementGeneration) {
      return { kind: 'superseded' };
    }
    if (!requirement.controller.signal.aborted) return undefined;
    return this.#failure({
      kind: 'retryable',
      stage: 'capability-probe',
      reason: 'deadline-exceeded',
    });
  }

  #waitForDeadline(
    requirement: ConsumerRequirement,
  ): Promise<Extract<BrowserAuthConsumerResult, { kind: 'failure' | 'superseded' }>> {
    return runPromise(Effect.gen({ self: this }, function* () {
      // The wait fails only when the requirement ends first, which supersedes its deadline.
      const waited = yield* Effect.result(portStep(() => waitFor(
        AUTH_PREFLIGHT_TIMEOUT_MS,
        requirement.controller.signal,
        this.#runner,
      )));
      if (waited._tag === 'Failure') return { kind: 'superseded' };
      if (requirement.generation !== this.#requirementGeneration) {
        return { kind: 'superseded' };
      }
      return this.#failure({
        kind: 'retryable',
        stage: 'capability-probe',
        reason: 'deadline-exceeded',
      });
    }));
  }

  #publicResult(outcome: SessionLoadOutcome): BrowserAuthConsumerResult {
    if (outcome.kind === 'authenticated') return { kind: 'authorized' };
    return outcome.kind === 'failure' ? this.#failure(outcome.failure) : outcome;
  }

  #send(
    credential: DpopAccessCredential,
    url: URL,
    init: RequestInit,
  ): Promise<Response> {
    return runPromise(Effect.gen({ self: this }, function* () {
      if (credential.generation !== this.#grants.generation) {
        return new Response(null, { status: 409 });
      }
      const proof = yield* portStep(() => this.#ports.dpop.createProof(credential.key, {
        accessToken: credential.accessToken,
        method: init.method ?? 'GET',
        url: url.toString(),
      }));
      if (proof.kind === 'failure') {
        this.#state.notifyFailure(proof.failure);
        return new Response(null, { status: 503 });
      }
      if (credential.generation !== this.#grants.generation) {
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
}
