import * as Effect from 'effect/Effect';

/**
 * Enters a Promise port (a Registry session method, a browser API) from
 * Effect: interruption aborts the signal it is handed, and a rejection stays
 * the failure as raised.
 */
export function portCall<A>(call: (signal: AbortSignal) => PromiseLike<A>): Effect.Effect<A, unknown> {
  return Effect.tryPromise({ try: call, catch: (cause) => cause });
}
