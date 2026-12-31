import * as Cause from 'effect/Cause';
import type * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';

import { runPromise } from '@daoyuan/effect-kit/run';

/**
 * Declares which failures of a port its caller can act on. It is given each
 * value as raised and returns the declared failure for it: the value itself
 * once `instanceof` recognized it, or a tagged error with it as `cause`. It
 * returns `undefined` for a value it does not recognize, which stays a defect.
 */
export type DeclareFailure<E extends Error> = (raised: unknown) => E | undefined;

/**
 * A Promise port (a provider, a store, a Drizzle query) as one step. Its
 * rejection and a synchronous throw of the call both stay the failure as
 * raised, so callers keep their `instanceof` and `code` checks and a local
 * handler sees either, as a `try` around `await port()` did. Interrupting the
 * step aborts `signal`. A port that may answer without a Promise
 * (`void | Promise<void>`) is called the same way.
 *
 * With `declare`, the step's error type is what `declare` returns; see
 * {@link declareFailures}. Without it nothing is known about the failure, so
 * its type stays `unknown`.
 */
export function portStep<A>(call: (signal: AbortSignal) => A | PromiseLike<A>): Effect.Effect<A, unknown>;
export function portStep<A, E extends Error>(
  call: (signal: AbortSignal) => A | PromiseLike<A>,
  declare: DeclareFailure<E>,
): Effect.Effect<A, E>;
export function portStep<A, E extends Error>(
  call: (signal: AbortSignal) => A | PromiseLike<A>,
  declare?: DeclareFailure<E>,
): Effect.Effect<A, unknown> {
  // Effect creates an AbortController for every `try` that declares a parameter.
  // Most ports take none, and a call without parameters cannot observe one.
  const step = Effect.tryPromise({
    try: call.length === 0
      ? async () => (call as () => A | PromiseLike<A>)()
      : async (signal: AbortSignal) => call(signal),
    catch: (cause) => cause,
  });
  return declare === undefined ? step : declareFailures(step, declare);
}

/**
 * Gives a step that fails with `unknown` (any port step above or below, a
 * transaction, an `Effect.try`) the error type its caller can act on. A
 * failure `declare` does not recognize becomes a defect of the same value, so
 * no recovery mistakes it for a declared one and the boundary reports it.
 * Defects, interruption and the failure's spans stay as they are.
 */
export function declareFailures<A, E extends Error, R>(
  self: Effect.Effect<A, unknown, R>,
  declare: DeclareFailure<E>,
): Effect.Effect<A, E, R> {
  return Effect.catchCause(self, (cause) => Effect.failCause(Cause.fromReasons(
    cause.reasons.map((reason): Cause.Reason<E> => {
      if (!Cause.isFailReason(reason)) return reason;
      const declared = declare(reason.error);
      return (declared === undefined ? Cause.makeDieReason(reason.error) : Cause.makeFailReason(declared))
        .annotate(Cause.reasonAnnotations(reason));
    }),
  )));
}

/**
 * A port step for a call that uses a resource its caller releases afterwards,
 * such as a callback handed a transaction. Like `portStep`, interrupting it
 * aborts `signal`; unlike `portStep`, the interruption then waits until the
 * call has settled, so the caller releases the resource only after the call
 * has stopped using it. A call that ignores `signal` keeps the interruption
 * waiting until it finishes. A call that then fails with anything but the
 * abort reason keeps that failure as a defect of the interruption: its write
 * or RPC may have done part of its work.
 */
export function settledPortStep<A>(call: (signal: AbortSignal) => A | PromiseLike<A>): Effect.Effect<A, unknown> {
  return Effect.callback<A, unknown>((resume) => {
    const controller = new AbortController();
    const called = settle(() => call(controller.signal));
    void called.then((outcome) => resume(outcome.ok ? Effect.succeed(outcome.value) : Effect.fail(outcome.error)));
    return Effect.suspend(() => {
      controller.abort();
      return Effect.flatMap(Effect.promise(() => called), (outcome) => lateFailure(outcome, controller.signal));
    });
  });
}

/**
 * What a call that settled after its interruption adds to the interruption:
 * nothing when it succeeded or failed with the abort reason, otherwise its own
 * failure as a defect.
 */
function lateFailure(outcome: Settled<unknown>, signal: AbortSignal): Effect.Effect<void> {
  return outcome.ok || outcome.error === signal.reason ? Effect.void : Effect.die(outcome.error);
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

/** Whether awaiting `value` would wait for it, so a caller can keep a plain result synchronous. */
export function isPromiseLike<A>(value: A | PromiseLike<A>): value is PromiseLike<A> {
  return (typeof value === 'object' || typeof value === 'function') && value !== null
    && typeof (value as { then?: unknown }).then === 'function';
}

/**
 * Several port calls under one signal, such as a request and the reading of
 * its body. Interrupting the exchange, as `Effect.timeoutOrElse` around it
 * does, aborts the signal, so a body that stalls after its headers stops with
 * the request. A single call takes the signal of `portStep` instead.
 */
export function withExchangeSignal<A, E>(
  exchange: (signal: AbortSignal) => Effect.Effect<A, E>,
): Effect.Effect<A, E> {
  return Effect.suspend(() => {
    const controller = new AbortController();
    return exchange(controller.signal).pipe(Effect.onInterrupt(() => Effect.sync(() => { controller.abort(); })));
  });
}

/**
 * Work whose platform calls stop at a deadline but which is itself awaited to
 * its end, because it also settles state the signal does not cover. The signal
 * aborts with `expired()` when `duration` passes on the running clock; `work`
 * is never interrupted by it. The deadline ends with the work.
 */
export function withDeadlineSignal<A, E>(
  duration: Duration.Input,
  expired: () => unknown,
  work: (signal: AbortSignal) => Effect.Effect<A, E>,
): Effect.Effect<A, E> {
  return Effect.scoped(Effect.gen(function* () {
    const controller = new AbortController();
    yield* Effect.forkScoped(Effect.sleep(duration).pipe(
      Effect.andThen(Effect.sync(() => { controller.abort(expired()); })),
    ));
    return yield* work(controller.signal);
  }));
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
 * lender rolls back or releases. A lender that rejects with that failure
 * resumes with the operation's whole Cause, so a defect stays a defect and a
 * finalizer's failure stays beside it; a lender that rejects with its own
 * error (a failed rollback) fails with it, and the operation's Cause stays
 * beside it too.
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
    // The operation's last failure: the error the callback rejected with, and the Cause behind it.
    let failed: Readonly<{ error: unknown; cause: Cause.Cause<unknown> }> | undefined;
    const use = async (resource: Resource): Promise<A> => {
      signal.throwIfAborted();
      let cause: Cause.Cause<unknown> | undefined;
      const run = operation(resource).pipe(Effect.onError((raised) => Effect.sync(() => { cause = raised; })));
      try {
        return await runPromise(run, { signal });
      } catch (error) {
        if (cause !== undefined) failed = { error, cause };
        throw error;
      }
    };
    const lent = settle(() => lend(use, signal));
    void lent.then((outcome) => resume(outcome.ok ? Effect.succeed(outcome.value) : lenderFailure(outcome.error, failed)));
    return Effect.suspend(() => {
      controller.abort();
      return Effect.flatMap(Effect.promise(() => lent), (outcome) => lateFailure(outcome, signal));
    });
  });
}

/** The lender's rejection, with the operation's own Cause when the operation failed in the callback. */
function lenderFailure(
  error: unknown,
  failed: Readonly<{ error: unknown; cause: Cause.Cause<unknown> }> | undefined,
): Effect.Effect<never, unknown> {
  if (failed === undefined) return Effect.fail(error);
  if (failed.error === error) return Effect.failCause(failed.cause);
  return Effect.failCause(Cause.combine(Cause.fail(error), failed.cause));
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
