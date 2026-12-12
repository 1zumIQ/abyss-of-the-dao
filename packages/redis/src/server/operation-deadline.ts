import 'server-only';

import { AsyncLocalStorage } from 'node:async_hooks';

import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';

import { fork, liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

export type RedisOperationDeadline = {
  run<T>(operation: () => Promise<T>): Promise<T>;
  signal(): AbortSignal;
};

export type RedisOperationDeadlineOptions = Readonly<{
  /** Names the logical operation in the timeout failure, such as `wiki.redis`. */
  operation?: string;
  /** Runs the deadline; tests pass a runner with a virtual clock. */
  runner?: EffectRunner;
}>;

/**
 * A Redis operation that outlasted its deadline. It is the reason its commands'
 * signal aborts with, so the request fails with it, and it keeps the
 * platform's `TimeoutError` name, which failure reports and readiness probes
 * classify as a timeout, as they did for `AbortSignal.timeout`.
 */
export class RedisOperationTimedOut extends Data.TaggedError('RedisOperationTimedOut')<{
  readonly operation: string;
  readonly timeoutMs: number;
}> {
  constructor(facts: Readonly<{ operation: string; timeoutMs: number }>) {
    super(facts);
    this.name = 'TimeoutError';
    this.message = `Redis operation ${facts.operation} exceeded ${facts.timeoutMs} ms`;
  }
}

const DEFAULT_OPERATION = 'redis.operation';

/**
 * One logical Redis operation shares one deadline across its commands. When
 * the deadline passes on the runner's clock, the commands' signal aborts with
 * `RedisOperationTimedOut`, and the operation settles as its commands react to
 * that abort: a command that honours the signal fails with the timeout, and a
 * caller that wraps transport failures (the site rate limiter) still sees them
 * wrapped. An operation that settles first stops the deadline.
 */
export function createRedisOperationDeadline(
  timeoutMs: number,
  { operation: operationName = DEFAULT_OPERATION, runner = liveRunner }: RedisOperationDeadlineOptions = {},
): RedisOperationDeadline {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
    throw new TypeError('Redis operation deadline must be a positive integer');
  }
  const activeSignal = new AsyncLocalStorage<AbortSignal>();
  const timedOut = () => new RedisOperationTimedOut({ operation: operationName, timeoutMs });

  function runWithin<T>(operation: () => Promise<T>): Effect.Effect<T, unknown> {
    return Effect.suspend(() => {
      const controller = new AbortController();
      // The operation starts here, synchronously, in its caller's async context.
      const pending = activeSignal.run(controller.signal, operation);
      // Rejections pass through as raised; the operation's own errors are its callers' contract.
      const settled = Effect.tryPromise({ try: () => pending, catch: (cause) => cause });
      return settled.pipe(Effect.timeoutOrElse({
        duration: timeoutMs,
        orElse: () => Effect.sync(() => { controller.abort(timedOut()); }).pipe(Effect.andThen(settled)),
      }));
    });
  }

  return {
    run<T>(operation: () => Promise<T>): Promise<T> {
      const inherited = activeSignal.getStore();
      if (inherited) return operation();
      return runPromise(runWithin(operation), { runner });
    },
    signal(): AbortSignal {
      const inherited = activeSignal.getStore();
      if (inherited) return inherited;
      // A command outside any operation has no end this module sees: its
      // signal aborts once the deadline passes, as `AbortSignal.timeout` did.
      const controller = new AbortController();
      fork(Effect.sleep(timeoutMs).pipe(Effect.andThen(Effect.sync(() => { controller.abort(timedOut()); }))), { runner });
      return controller.signal;
    },
  };
}
