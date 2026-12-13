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

/**
 * Runs `operation` inside a callback API that lends a resource for the length
 * of the callback, such as a connection pool or a transaction. The callback
 * runs the Effect; interrupting the step interrupts it, and its failure
 * rejects the callback as raised, so the lender rolls back or releases.
 */
export function withLent<Resource, A>(
  lend: <Result>(use: (resource: Resource) => Promise<Result>, signal: AbortSignal) => PromiseLike<Result>,
  operation: (resource: Resource) => Effect.Effect<A, unknown>,
): Effect.Effect<A, unknown> {
  return portStep((signal) => lend((resource) => runPromise(operation(resource), { signal }), signal));
}

/** A database executor: it opens a database, runs `operation` on it and closes it. */
export type DatabaseExecutor<Database, Environment> = <Result>(
  operation: (database: Database) => Promise<Result>,
  environment?: Environment,
) => Promise<Result>;

/** Runs `operation` on the database that `execute` opens for it. */
export function onDatabase<Database, A, Environment = never>(
  execute: DatabaseExecutor<Database, Environment>,
  operation: (database: Database) => Effect.Effect<A, unknown>,
  environment?: Environment,
): Effect.Effect<A, unknown> {
  return withLent((use) => execute(use, environment), operation);
}

/** A database that runs a callback in one transaction, as Drizzle's `transaction` does. */
export type TransactionalDatabase<Transaction, Config> = Readonly<{
  transaction: <Result>(body: (transaction: Transaction) => Promise<Result>, config?: Config) => Promise<Result>;
}>;

/** Runs `body` in one transaction, which a failure or an interruption rolls back. */
export function inTransaction<Transaction, A, Config = never>(
  database: TransactionalDatabase<Transaction, Config>,
  body: (transaction: Transaction) => Effect.Effect<A, unknown>,
  config?: Config,
): Effect.Effect<A, unknown> {
  return withLent((use) => database.transaction(use, config), body);
}
