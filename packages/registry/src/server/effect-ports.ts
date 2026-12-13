import 'server-only';

import type {
  WorkshopDatabase,
  WorkshopDatabaseExecutor,
  WorkshopDatabaseTransaction,
} from '@daoyuan/database/workshop/contract';
import * as Effect from 'effect/Effect';

import { runPromise } from '@daoyuan/effect-kit/run';

/**
 * A Promise port (a provider, a store, a Drizzle query) as one step. Its
 * rejection and a synchronous throw of the call both stay the failure as
 * raised, so callers keep their `instanceof` and `code` checks and a local
 * handler sees either, as a `try` around `await port()` did. Interrupting the
 * step aborts `signal`. A port that may answer without a Promise
 * (`void | Promise<void>`) is called the same way.
 */
export function portStep<A>(call: (signal: AbortSignal) => A | PromiseLike<A>): Effect.Effect<A, unknown> {
  return Effect.tryPromise({ try: async (signal) => call(signal), catch: (cause) => cause });
}

/** Runs `operation` on the database that `execute` opens for it. */
export function onDatabase<A>(
  execute: WorkshopDatabaseExecutor,
  operation: (database: WorkshopDatabase) => Effect.Effect<A, unknown>,
  environment?: Parameters<WorkshopDatabaseExecutor>[1],
): Effect.Effect<A, unknown> {
  return portStep((signal) => execute((database) => runPromise(operation(database), { signal }), environment));
}

/** Runs `body` in one Drizzle transaction, which a failure or an interruption rolls back. */
export function inTransaction<A>(
  database: WorkshopDatabase,
  body: (transaction: WorkshopDatabaseTransaction) => Effect.Effect<A, unknown>,
  config?: Parameters<WorkshopDatabase['transaction']>[1],
): Effect.Effect<A, unknown> {
  return portStep((signal) => database.transaction((transaction) => runPromise(body(transaction), { signal }), config));
}

/**
 * What a port call returned, as one step: a Promise, a lazy Drizzle query or a
 * plain value, as `await` takes them. A rejection stays the failure as raised.
 * The value is created where the step is, as an awaited expression is, so type
 * narrowing still applies. The call runs before the step exists, so its
 * synchronous throw is not this step's failure: where a local handler must see
 * one, call the port inside `portStep`.
 */
export function awaitPort<A>(pending: A | PromiseLike<A>): Effect.Effect<A, unknown> {
  return isPromiseLike(pending)
    ? Effect.tryPromise({ try: () => pending, catch: (cause) => cause })
    : Effect.succeed(pending);
}

function isPromiseLike<A>(value: A | PromiseLike<A>): value is PromiseLike<A> {
  return (typeof value === 'object' || typeof value === 'function') && value !== null
    && typeof (value as { then?: unknown }).then === 'function';
}

/** An Effect operation as the Promise function a port declares. */
export function promiseFunction<Args extends readonly unknown[], A>(
  operation: (...args: Args) => Effect.Effect<A, unknown>,
): (...args: Args) => Promise<A> {
  return (...args) => runPromise(operation(...args));
}
