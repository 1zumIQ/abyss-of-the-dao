import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';

import { nextEvent } from '@daoyuan/effect-kit/dom';

/** A wait that ran out of time; `waitedFor` names what never happened. */
export class WaitTimedOut extends Data.TaggedError('WaitTimedOut')<{
  readonly waitedFor: string;
  readonly timeoutMs: number;
  readonly message: string;
  readonly cause?: unknown;
}> {}

/**
 * Runs `effect` until `signal` aborts (an operation's deadline), which
 * interrupts it and fails with the signal's reason, as the platform reports
 * an aborted call.
 */
export function untilAborted<A, E>(effect: Effect.Effect<A, E>, signal: AbortSignal | undefined): Effect.Effect<A, E | unknown> {
  if (signal === undefined) return effect;
  const aborted = Effect.suspend(() => (signal.aborted ? Effect.void : nextEvent(signal, 'abort').pipe(Effect.asVoid)))
    .pipe(Effect.andThen(Effect.suspend(() => Effect.fail(signal.reason as unknown))));
  return Effect.raceFirst(effect, aborted);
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
 * unbounded. The signal aborts when the exchange is interrupted, so the body
 * read stops with the request. `signal` ends the exchange as the platform
 * would; one still running after `timeoutMs` is interrupted and fails with
 * `RequestTimedOut` naming `waitedFor`.
 */
export function fetchWithin<A>(
  exchange: (signal: AbortSignal) => Effect.Effect<A, unknown>,
  options: Readonly<{ signal: AbortSignal; timeoutMs: number; waitedFor: string }>,
): Effect.Effect<A, unknown> {
  const { signal, timeoutMs, waitedFor } = options;
  const request = Effect.suspend(() => {
    const controller = new AbortController();
    return exchange(controller.signal).pipe(Effect.onInterrupt(() => Effect.sync(() => { controller.abort(); })));
  });
  return untilAborted(request, signal).pipe(Effect.timeoutOrElse({
    duration: timeoutMs,
    orElse: () => Effect.fail(new RequestTimedOut({ waitedFor, timeoutMs, message: `${waitedFor} did not answer within ${timeoutMs} ms` })),
  }));
}
