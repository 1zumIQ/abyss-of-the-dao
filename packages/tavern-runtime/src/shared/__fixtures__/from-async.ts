import * as Effect from 'effect/Effect';

/**
 * A test double's async body as the Effect a port method returns. It starts
 * when the Effect runs, and a rejection or throw is the method's failure, as
 * the SillyTavern adapter fails.
 */
export function fromAsync<A>(evaluate: () => Promise<A>): Effect.Effect<A, unknown> {
  return Effect.tryPromise({ try: evaluate, catch: (error) => error });
}
