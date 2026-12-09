import 'server-only';

import * as Data from 'effect/Data';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';

import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

/**
 * A bounded asset call ran past its deadline. Its `name` is `TimeoutError`, as
 * the platform's own deadline was, so failure records classify it as a
 * network timeout exactly as before; the tag and facts name the deadline.
 */
export class WorkshopAssetDeadlineExceeded extends Data.TaggedError('WorkshopAssetDeadlineExceeded')<{
  /** The bounded call, a single-token label such as `blob_delete_verify`. */
  readonly operation: string;
  readonly durationMs: number;
}> {
  constructor(facts: Readonly<{ operation: string; durationMs: number }>) {
    super(facts);
    this.name = 'TimeoutError';
    this.message = `Workshop asset operation ${facts.operation} exceeded ${facts.durationMs} ms`;
  }
}

export type WorkshopAssetDeadline = Readonly<{
  /** Names the bounded call in traces, failure spans and the expiry failure. */
  operation: string;
  durationMs: number;
  /** The failure the caller sees when the deadline passes first; by default `WorkshopAssetDeadlineExceeded`. */
  expired?: () => unknown;
}>;

export type WorkshopAssetCallOptions = Readonly<{
  /** The caller's signal: aborting it aborts the call with the caller's own reason. */
  signal?: AbortSignal;
  runner?: EffectRunner;
}>;

/**
 * Use only for a call with no side effect that outlives the race, or one that
 * fully obeys its signal (a body read, a HEAD): work that writes state the
 * signal does not cover takes `runWorkshopAssetWorkWithDeadlineSignal`.
 *
 * Runs one signal-taking call under a deadline on the runner's clock. The
 * call's signal aborts when the caller aborts (with the caller's reason) or
 * when the deadline interrupts it; the call's own rejection stays as raised,
 * and an expiry rejects with the deadline's failure without waiting for a call
 * that ignores its signal.
 */
export function runWorkshopAssetCallWithin<Result>(
  call: (signal: AbortSignal) => Promise<Result>,
  deadline: WorkshopAssetDeadline,
  { signal: callerSignal, runner = liveRunner }: WorkshopAssetCallOptions = {},
): Promise<Result> {
  const { operation, durationMs } = deadline;
  const expired = deadline.expired ?? (() => new WorkshopAssetDeadlineExceeded({ operation, durationMs }));
  const bounded = Effect.tryPromise({
    try: (signal) => call(callerSignal === undefined ? signal : AbortSignal.any([callerSignal, signal])),
    // The call's failures keep their identity: callers classify them by class and code.
    catch: (cause) => cause,
  }).pipe(
    Effect.timeoutOrElse({
      duration: Duration.millis(durationMs),
      orElse: () => Effect.fail(expired()),
    }),
    Effect.withSpan(`assets.${operation}`),
  );
  return runPromise(bounded, { runner });
}

export type WorkshopAssetSignalDeadline = Readonly<{
  /** Names the bounded work in traces and failure spans. */
  operation: string;
  durationMs: number;
  /** The signal's abort reason when the deadline passes. */
  expired: () => unknown;
}>;

/**
 * Runs `work` with a signal that aborts with the deadline's failure when the
 * deadline passes on the runner's clock, or with the caller's reason when the
 * caller aborts, and waits for the work to finish: work that also settles
 * state the signal does not cover (a transaction beside a storage call) is
 * never abandoned half-way, it only sees the abort at its next signal-taking
 * call or check, and whatever runs after it starts only once it has stopped.
 * The deadline timer is released when the work ends.
 */
export function runWorkshopAssetWorkWithDeadlineSignal<Result>(
  work: (signal: AbortSignal) => Promise<Result>,
  deadline: WorkshopAssetSignalDeadline,
  { signal: callerSignal, runner = liveRunner }: WorkshopAssetCallOptions = {},
): Promise<Result> {
  const { operation, durationMs, expired } = deadline;
  const bounded = Effect.gen(function* () {
    // The signal is for the platform calls inside `work`; the deadline fiber is this scope's.
    const deadlineSignal = new AbortController();
    yield* Effect.forkScoped(Effect.sleep(Duration.millis(durationMs)).pipe(
      Effect.andThen(Effect.sync(() => deadlineSignal.abort(expired()))),
    ));
    const signal = callerSignal === undefined
      ? deadlineSignal.signal
      : AbortSignal.any([callerSignal, deadlineSignal.signal]);
    return yield* Effect.tryPromise({
      try: () => work(signal),
      // The work's failures keep their identity: callers classify them by class and code.
      catch: (cause) => cause,
    });
  }).pipe(Effect.scoped, Effect.withSpan(`assets.${operation}`));
  return runPromise(bounded, { runner });
}
