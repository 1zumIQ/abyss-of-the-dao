import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';

import { runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

/** A wait that ran out of time; `waitedFor` names what never happened. */
export class WaitTimedOut extends Data.TaggedError('WaitTimedOut')<{
  readonly waitedFor: string;
  readonly timeoutMs: number;
  readonly message: string;
  readonly cause?: unknown;
}> {}

/** What an operation's wait runs under: its signal interrupts it, and tests swap the clock through `runner`. */
export type Waiting = Readonly<{ signal?: AbortSignal | undefined; runner?: EffectRunner | undefined }>;

/** Runs a wait from an operation's Promise code, failing with the error it raised. */
export function runWait<A, E>(effect: Effect.Effect<A, E>, { signal, runner }: Waiting): Promise<A> {
  return runPromise(effect, { ...(signal === undefined ? {} : { signal }), ...(runner === undefined ? {} : { runner }) });
}

/**
 * A request that did not answer in time. Its name stays the platform's
 * `TimeoutError`, which operator messages print.
 */
class RequestTimedOut extends Data.TaggedError('RequestTimedOut')<{
  readonly waitedFor: string;
  readonly timeoutMs: number;
  readonly message: string;
}> {
  override readonly name = 'TimeoutError';
}

/**
 * Runs a whole request exchange with a deadline: `exchange` sends the request
 * with the signal it is given and reads the response body before it returns,
 * because a deadline that ends at the response headers leaves a stalled body
 * unbounded. `signal` aborts the exchange as the platform would; one still
 * running after `timeoutMs` is cancelled (its signal aborts the body read too)
 * and fails with `RequestTimedOut` naming `waitedFor`.
 */
export function fetchWithin<A>(
  exchange: (signal: AbortSignal) => Promise<A>,
  options: Waiting & Readonly<{ signal: AbortSignal; timeoutMs: number; waitedFor: string }>,
): Promise<A> {
  const { signal, timeoutMs, waitedFor } = options;
  return runWait(Effect.tryPromise({
    try: (cancelled) => exchange(AbortSignal.any([signal, cancelled])),
    catch: (cause) => cause,
  }).pipe(Effect.timeoutOrElse({
    duration: timeoutMs,
    orElse: () => Effect.fail(new RequestTimedOut({ waitedFor, timeoutMs, message: `${waitedFor} did not answer within ${timeoutMs} ms` })),
  })), { runner: options.runner });
}
