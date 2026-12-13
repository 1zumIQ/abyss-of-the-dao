'use client';

import * as Effect from 'effect/Effect';

import { nextEvent } from '@daoyuan/effect-kit/dom';
import { awaitPort } from '@daoyuan/effect-kit/ports';

/**
 * Settles with `operation` unless `signal` aborts first; the abort then wins
 * with `abortReason(signal)`. A non-Error rejection is wrapped so callers can
 * always classify the failure. The operation itself keeps running: only its
 * owner can stop it, through the same signal.
 */
export function settleBeforeAbort<T>(
  operation: PromiseLike<T>,
  signal: AbortSignal,
  options: Readonly<{
    abortReason(signal: AbortSignal): Error;
    failureMessage: string;
  }>,
): Effect.Effect<T, Error> {
  if (signal.aborted) return Effect.fail(options.abortReason(signal));
  return Effect.raceFirst(
    awaitPort(operation).pipe(Effect.mapError((error) => (
      error instanceof Error
        ? error
        : new Error(options.failureMessage, { cause: error })
    ))),
    Effect.flatMap(
      nextEvent(signal, 'abort'),
      () => Effect.fail(options.abortReason(signal)),
    ),
  );
}
