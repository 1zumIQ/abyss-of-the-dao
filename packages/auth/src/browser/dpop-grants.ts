import * as Effect from 'effect/Effect';

import {
  DPOP_ACCESS_TOKEN_TTL_SECONDS,
  DPOP_TOKEN_EXCHANGE_ERROR_STATUS,
  encodeDpopTokenExchangeError,
  type ConsumerPolicyId,
} from '@daoyuan/auth/contracts';
import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { readFailureKind } from '@daoyuan/effect-kit/failure-run';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import type { BrowserAuthState } from './auth-state';
import { decodeDpopGrantMetadata, type DpopGrantMetadata } from './dpop-persistence';
import { storageFailure, unexpectedFailure } from './failures';
import { CLIENT_CLOCK_SKEW_TOLERANCE_MS } from './timing';
import type {
  AuthDpopKeyHandle,
  AuthDpopPersistentCredential,
  AuthDpopPersistentState,
  BrowserAuthPorts,
} from './ports';
import type { AuthAdapterFailure, BrowserConsumerAuthorization } from './types';

const DPOP_ACCESS_TOKEN_TTL_MS = DPOP_ACCESS_TOKEN_TTL_SECONDS * 1_000;

export type DpopAccessCredential = Readonly<{
  accessToken: string;
  expiresAt: number;
  generation: string;
  key: AuthDpopKeyHandle;
}>;

type DpopExchangeOutcome =
  | Readonly<{ kind: 'success'; credential: DpopAccessCredential }>
  | Readonly<{ kind: 'response'; response: Response }>;

export function tokenExchangeErrorResponse(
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

/**
 * The scoped DPoP grant this browser stores, and the access tokens exchanged
 * from it. Every access token belongs to one stored generation.
 */
export class DpopGrants {
  readonly #ports: BrowserAuthPorts;
  readonly #state: BrowserAuthState;
  readonly #credentials = new Map<ConsumerPolicyId, DpopAccessCredential>();
  readonly #exchanges = new Map<ConsumerPolicyId, Promise<DpopExchangeOutcome>>();
  #stored: AuthDpopPersistentState | undefined;
  #metadata: DpopGrantMetadata | undefined;
  #rejectedGeneration: string | undefined;
  #reading: Promise<AuthDpopPersistentState | AuthAdapterFailure> | undefined;

  constructor(ports: BrowserAuthPorts, state: BrowserAuthState) {
    this.#ports = ports;
    this.#state = state;
  }

  get generation(): string | undefined {
    return this.#stored?.generation;
  }

  /** Whether the stored grant allows the consumer; undefined without a readable grant. */
  allows(consumerPolicyId: ConsumerPolicyId): boolean | undefined {
    return this.#metadata?.consumerPolicyIds.includes(consumerPolicyId);
  }

  authorization(consumerPolicyId: ConsumerPolicyId): BrowserConsumerAuthorization | undefined {
    return this.authorizations()
      .find((authorization) => authorization.consumerPolicyId === consumerPolicyId);
  }

  authorizations(): readonly BrowserConsumerAuthorization[] {
    const state = this.#stored;
    const metadata = this.#metadata;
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

  refresh(): Promise<
    AuthDpopPersistentState | AuthAdapterFailure
  > {
    if (this.#reading) return this.#reading;
    const reading = this.#ports.dpopStorage.read();
    const read = awaitPort(reading).pipe(Effect.map((result) => {
      if (result.kind === 'failure') {
        const failure = storageFailure(result);
        // Every page reads the store, and one a browser refuses is ordinary: the login or
        // logout that needs it reports it. A bug is reported here.
        if (readFailureKind(result.cause) === 'defect') this.#state.notifyFailure(failure);
        return failure;
      }
      // Logout can discard this read while its IndexedDB transaction finishes.
      // Only the current read may publish credentials back into shared state.
      if (this.#reading !== request) {
        return this.#stored ?? storageFailure();
      }
      return this.#adopt(result.state);
    }));
    const request: Promise<AuthDpopPersistentState | AuthAdapterFailure> = runPromise(read.pipe(
      failWithRecordedDefects,
      // The port answers every storage failure, so anything raised here is a bug. The caller
      // still gets an answer: it goes on without the credential.
      Effect.catch((error) => Effect.sync((): AuthAdapterFailure => {
        const failure = unexpectedFailure('credential-storage', error);
        this.#state.notifyFailure(failure);
        return failure;
      })),
      // The read above always suspends, so this runs after `request` is assigned.
      Effect.ensuring(Effect.sync(() => {
        if (this.#reading === request) this.#reading = undefined;
      })),
    ));
    this.#reading = request;
    return request;
  }

  /**
   * Stores a new grant over the `baseline` the login read. A login that ended
   * while its write committed puts the baseline back.
   */
  install(
    baseline: AuthDpopPersistentState,
    credential: AuthDpopPersistentCredential,
    isActive: () => boolean,
  ): Effect.Effect<AuthAdapterFailure | undefined, unknown> {
    return Effect.gen({ self: this }, function* () {
      const installed = yield* portStep(() => this.#ports.dpopStorage.writeCredential(
        baseline.generation,
        credential,
      ));
      if (!isActive()) {
        if (installed.kind === 'committed') {
          const baselineCredential = baseline.credential;
          const restored = baselineCredential
            ? (yield* portStep(() => this.#ports.dpopStorage.writeCredential(
                installed.state.generation,
                baselineCredential,
              )))
            : (yield* portStep(() => this.#ports.dpopStorage.clear(installed.state.generation)));
          if (restored.kind !== 'failure') {
            this.#adopt(restored.state);
          } else {
            this.#state.notifyFailure(storageFailure(restored));
            this.drop();
          }
        }
        return undefined;
      }
      if (installed.kind === 'failure') return storageFailure(installed);
      this.#adopt(installed.state);
      if (installed.kind === 'superseded') {
        return { kind: 'terminal', stage: 'credential-storage', reason: 'session-superseded' };
      }
      this.#ports.sessionBroadcast.broadcast();
      return undefined;
    });
  }

  /** Deletes the stored grant once a Cookie session replaces it, while the read that found the session is current. */
  replaceWithSession(isCurrent: () => boolean): Effect.Effect<void, unknown> {
    return Effect.gen({ self: this }, function* () {
      const persistent = yield* portStep(() => this.refresh());
      if (!isCurrent()) return;
      if ('kind' in persistent) {
        this.drop();
      } else if (persistent.credential) {
        const cleared = yield* portStep(() => this.#ports.dpopStorage.clear(persistent.generation));
        // Storage settled whether or not this read is still current. Memory that
        // already left this generation holds something newer than the result.
        if (this.#stored?.generation === persistent.generation) {
          if (cleared.kind === 'failure') {
            // The grant stays on this device although the Cookie session replaced it.
            this.#state.notifyFailure(storageFailure(cleared));
            this.#reject(persistent.generation);
          } else {
            this.#adopt(cleared.state);
          }
        }
        if (cleared.kind === 'committed') this.#ports.sessionBroadcast.broadcast();
      }
    });
  }

  /** Deletes the grant for a logout, from memory at once and then from storage. */
  revoke(isCurrent: () => boolean): Effect.Effect<AuthAdapterFailure | undefined, unknown> {
    return Effect.gen({ self: this }, function* () {
      const generation = this.#stored?.generation;
      this.drop();
      if (!this.#ports.dpopStorage.isSupported()) return undefined;
      const cleared = yield* portStep(() => this.#ports.dpopStorage.clear());
      if (!isCurrent()) return undefined;
      if (cleared.kind === 'failure') {
        if (generation) this.#reject(generation);
        return storageFailure(cleared);
      }
      this.#adopt(cleared.state);
      // Other tabs adopt the cleared DPoP state now, but still read a valid
      // Cookie until the logout request deletes it.
      if (cleared.kind === 'committed') this.#ports.sessionBroadcast.broadcast();
      return undefined;
    });
  }

  #adopt(
    state: AuthDpopPersistentState,
  ): AuthDpopPersistentState {
    // A pending read may have fetched its record before this state was stored.
    this.#reading = undefined;
    if (
      this.#rejectedGeneration
      && state.generation !== this.#rejectedGeneration
    ) {
      this.#rejectedGeneration = undefined;
    }
    const adopted = (
      state.generation === this.#rejectedGeneration
      && state.credential
    )
      ? Object.freeze({ ...state, credential: null })
      : state;
    const changed = adopted.generation !== this.#stored?.generation;
    if (changed) this.dropAccess();
    this.#stored = adopted;
    this.#metadata = adopted.credential
      ? decodeDpopGrantMetadata(adopted.credential.grant)
        ?? undefined
      : undefined;
    // Time can expire a grant without a storage mutation or a new generation.
    this.#syncConsumerAuthorizations();
    return adopted;
  }

  #reject(generation: string): void {
    this.#rejectedGeneration = generation;
    this.drop();
  }

  drop(): void {
    const hadState = this.#stored !== undefined
      || this.#credentials.size > 0;
    this.#reading = undefined;
    this.#stored = undefined;
    this.#metadata = undefined;
    this.dropAccess();
    if (hadState) this.#syncConsumerAuthorizations();
  }

  /** Forgets the exchanged access tokens; the stored grant stays. */
  dropAccess(): void {
    this.#credentials.clear();
    this.#exchanges.clear();
  }

  discardAccessToken(consumerPolicyId: ConsumerPolicyId, accessToken: string): void {
    if (this.#credentials.get(consumerPolicyId)?.accessToken === accessToken) {
      this.#credentials.delete(consumerPolicyId);
    }
  }

  #validConsumerCredential(
    consumerPolicyId: ConsumerPolicyId,
  ): DpopAccessCredential | undefined {
    const credential = this.#credentials.get(consumerPolicyId);
    if (!credential) return undefined;
    if (
      credential.generation === this.#stored?.generation
      && credential.expiresAt > this.#ports.clock.now()
    ) {
      return credential;
    }
    this.#credentials.delete(consumerPolicyId);
    return undefined;
  }

  #syncConsumerAuthorizations(): void {
    const authorizations = this.authorizations();
    const previous = this.#state.snapshot.consumerAuthorizations;
    if (previous.length === authorizations.length && authorizations.every((next, index) => {
      const current = previous[index];
      return current?.consumerPolicyId === next.consumerPolicyId
        && current.authorizationId === next.authorizationId
        && current.expiresAt === next.expiresAt;
    })) return;
    this.#state.publish({ consumerAuthorizations: authorizations });
  }

  exchange(
    consumerPolicyId: ConsumerPolicyId,
    signal: AbortSignal,
  ): Promise<DpopExchangeOutcome> {
    const cached = this.#validConsumerCredential(consumerPolicyId);
    if (cached) return Promise.resolve({ kind: 'success', credential: cached });
    const active = this.#exchanges.get(consumerPolicyId);
    if (active) return active;
    const exchange: Promise<DpopExchangeOutcome> = runPromise(awaitPort(
      this.#runExchange(consumerPolicyId, signal),
    ).pipe(
      // Awaiting the exchange always suspends, so this runs after `exchange` is assigned.
      Effect.ensuring(Effect.sync(() => {
        if (this.#exchanges.get(consumerPolicyId) === exchange) {
          this.#exchanges.delete(consumerPolicyId);
        }
      })),
    ));
    this.#exchanges.set(consumerPolicyId, exchange);
    return exchange;
  }

  #runExchange(
    consumerPolicyId: ConsumerPolicyId,
    signal: AbortSignal,
  ): Promise<DpopExchangeOutcome> {
    return runPromise(Effect.gen({ self: this }, function* () {
      signal.throwIfAborted();
      const persistent = yield* portStep(() => this.refresh());
      signal.throwIfAborted();
      if ('kind' in persistent) {
        return {
          kind: 'response',
          response: tokenExchangeErrorResponse('service-unavailable'),
        };
      }
      const metadata = this.#metadata;
      if (!persistent.credential || !metadata) {
        return {
          kind: 'response',
          response: tokenExchangeErrorResponse('reauth-required'),
        };
      }
      if (!metadata.consumerPolicyIds.includes(consumerPolicyId)) {
        return {
          kind: 'response',
          response: tokenExchangeErrorResponse('consumer-not-authorized'),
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
          this.#state.notifyFailure(proof.failure);
          return {
            kind: 'response',
            response: tokenExchangeErrorResponse('service-unavailable'),
          };
        }
        const { grant } = persistent.credential;
        const exchanged = yield* portStep(() => this.#ports.http.exchangeDpopToken({
          grant,
          consumerPolicyId,
        }, proof.value, signal));
        signal.throwIfAborted();
        const latest = yield* portStep(() => this.refresh());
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
              response: tokenExchangeErrorResponse('service-unavailable'),
            };
          }
          const credential = Object.freeze({
            accessToken: exchanged.value.accessToken,
            expiresAt: Math.min(expiresAt, now + DPOP_ACCESS_TOKEN_TTL_MS),
            generation,
            key,
          }) satisfies DpopAccessCredential;
          this.#credentials.set(consumerPolicyId, credential);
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
            this.#state.notifyFailure(storageFailure(cleared));
            this.#reject(generation);
            return {
              kind: 'response',
              response: tokenExchangeErrorResponse('service-unavailable'),
            };
          }
          this.#adopt(cleared.state);
          if (cleared.kind === 'committed') this.#ports.sessionBroadcast.broadcast();
          if (cleared.kind === 'superseded') {
            return { kind: 'response', response: new Response(null, { status: 409 }) };
          }
        }
        if (exchanged.kind === 'error') {
          if (exchanged.error === 'service-unavailable') {
            this.#state.notifyFailure({
              kind: 'retryable', stage: 'grant-exchange', reason: 'server-unavailable',
              diagnostics: exchanged.diagnostics,
            });
          }
          return {
            kind: 'response',
            response: tokenExchangeErrorResponse(
              exchanged.error,
              exchanged.retryAfterSeconds,
            ),
          };
        }
        this.#state.notifyFailure(exchanged.failure);
        return {
          kind: 'response',
          response: tokenExchangeErrorResponse('service-unavailable'),
        };
      }
      return {
        kind: 'response',
        response: tokenExchangeErrorResponse('invalid-dpop-proof'),
      };
    }));
  }
}
