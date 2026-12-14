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
 * A port step for a call that uses a resource its caller releases afterwards,
 * such as a callback handed a transaction. Like `portStep`, interrupting it
 * aborts `signal`; unlike `portStep`, the interruption then waits until the
 * call has settled, so the caller releases the resource only after the call
 * has stopped using it. A call that ignores `signal` keeps the interruption
 * waiting until it finishes.
 */
export function settledPortStep<A>(call: (signal: AbortSignal) => A | PromiseLike<A>): Effect.Effect<A, unknown> {
  return Effect.callback<A, unknown>((resume) => {
    const controller = new AbortController();
    const called = settle(() => call(controller.signal));
    void called.then((outcome) => resume(outcome.ok ? Effect.succeed(outcome.value) : Effect.fail(outcome.error)));
    return Effect.suspend(() => {
      controller.abort();
      return Effect.asVoid(Effect.promise(() => called));
    });
  });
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
 * runs the Effect, and its failure rejects the callback as raised, so the
 * lender rolls back or releases.
 *
 * Interrupting the step interrupts the operation and then waits until the
 * lender has settled, so a caller never resumes while a rollback or release
 * is still pending. A callback the lender starts after the interruption (a
 * `BEGIN` that answers late) runs nothing and rejects, so the lender rolls
 * back. A lender that fails while cleaning up keeps that failure as a defect
 * of the interruption. Once the lender has committed, nothing is undone.
 */
export function withLent<Resource, A>(
  lend: <Result>(use: (resource: Resource) => Promise<Result>, signal: AbortSignal) => PromiseLike<Result>,
  operation: (resource: Resource) => Effect.Effect<A, unknown>,
): Effect.Effect<A, unknown> {
  return Effect.callback<A, unknown>((resume) => {
    const controller = new AbortController();
    const { signal } = controller;
    const use = async (resource: Resource): Promise<A> => {
      signal.throwIfAborted();
      return runPromise(operation(resource), { signal });
    };
    const lent = settle(() => lend(use, signal));
    void lent.then((outcome) => resume(outcome.ok ? Effect.succeed(outcome.value) : Effect.fail(outcome.error)));
    return Effect.suspend(() => {
      controller.abort();
      return Effect.flatMap(Effect.promise(() => lent), (outcome) => (
        outcome.ok || outcome.error === signal.reason ? Effect.void : Effect.die(outcome.error)
      ));
    });
  });
}

type Settled<A> = Readonly<{ ok: true; value: A }> | Readonly<{ ok: false; error: unknown }>;

/** The outcome of `start`, which never rejects; a synchronous throw is its failure. */
function settle<A>(start: () => A | PromiseLike<A>): Promise<Settled<A>> {
  try {
    return Promise.resolve(start()).then(
      (value): Settled<A> => ({ ok: true, value }),
      (error: unknown): Settled<A> => ({ ok: false, error }),
    );
  } catch (error) {
    return Promise.resolve({ ok: false, error });
  }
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
