'use client';

import * as Effect from 'effect/Effect';

import { untilAborted } from '@daoyuan/effect-kit/dom';
import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import type { EffectRunner } from '@daoyuan/effect-kit/run';

/** Record progress without starting a new timer for every chunk of a download. */
export function startIdleDeadline(
  runner: EffectRunner,
  idleMs: number,
  expire: (elapsedMs: number) => void,
) {
  const lifetime = createLifetime(runner);
  const timer = lifetime.slot();
  const clock = runner.runSync(Effect.clockWith(Effect.succeed));
  const now = () => Number(clock.monotonicTimeNanosUnsafe() / 1_000_000n);
  const startedAt = now();
  let lastProgress = startedAt;
  function check() {
    const current = now();
    const remaining = idleMs - (current - lastProgress);
    if (remaining > 0) timer.arm(remaining, check);
    else expire(current - startedAt);
  }
  timer.arm(idleMs, check);
  return {
    progress: () => { lastProgress = now(); },
    close: lifetime.close,
  };
}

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
  return untilAborted(
    awaitPort(operation).pipe(Effect.mapError((error) => (
      error instanceof Error
        ? error
        : new Error(options.failureMessage, { cause: error })
    ))),
    signal,
    options.abortReason,
  );
}
