'use client';
import type * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';

import { runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

/** The clock a request helper's deadline and retries run on; tests pass a virtual one. */
export type RequestTiming = Readonly<{ runner?: EffectRunner }>;

export function runRequest<Value, Failure>(effect: Effect.Effect<Value, Failure>, { runner }: RequestTiming): Promise<Value> {
  return runPromise(effect, runner === undefined ? {} : { runner });
}

/**
 * Sends a request the platform aborts once `deadline` passes on the clock. The
 * fetch rejects with the `TimeoutError` that `AbortSignal.timeout` raises, so
 * the request helpers classify a late answer as before: an uncertain mutation
 * or an interrupted read. The deadline ends with the request.
 */
export function requestWithin<Value>(
  deadline: Duration.Input,
  send: (signal: AbortSignal) => Promise<Value>,
): Effect.Effect<Value, unknown> {
  return Effect.scoped(Effect.gen(function* () {
    const controller = new AbortController();
    yield* Effect.forkScoped(Effect.sleep(deadline).pipe(Effect.andThen(Effect.sync(() => {
      controller.abort(new DOMException('signal timed out', 'TimeoutError'));
    }))));
    return yield* Effect.tryPromise({ try: () => send(controller.signal), catch: (cause) => cause });
  }));
}

/** `requestWithin` for a caller that awaits a Promise. */
export function sendWithin<Value>(
  deadline: Duration.Input,
  send: (signal: AbortSignal) => Promise<Value>,
  timing: RequestTiming = {},
): Promise<Value> {
  return runRequest(requestWithin(deadline, send), timing);
}
