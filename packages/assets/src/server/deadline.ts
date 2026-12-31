import 'server-only';

import * as Data from 'effect/Data';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';

import { portStep, withDeadlineSignal } from '@daoyuan/effect-kit/ports';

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
  /**
   * The failure the caller sees, or the abort reason the work sees, when the
   * deadline passes first; by default `WorkshopAssetDeadlineExceeded`.
   */
  expired?: () => unknown;
}>;

function expiryOf({ operation, durationMs, expired }: WorkshopAssetDeadline): () => unknown {
  return expired ?? (() => new WorkshopAssetDeadlineExceeded({ operation, durationMs }));
}

export type WorkshopAssetCallOptions = Readonly<{
  /** The caller's signal: aborting it aborts the call with the caller's own reason. */
  signal?: AbortSignal;
}>;

/** Stops work whose signal aborted, with the abort's reason, before a step that takes no signal. */
export function failWhenAborted(signal: AbortSignal | undefined): Effect.Effect<void, unknown> {
  return Effect.suspend(() => (signal?.aborted ? Effect.fail<unknown>(signal.reason) : Effect.void));
}

/**
 * Use only for a call with no side effect that outlives the race, or one that
 * fully obeys its signal (a body read, a HEAD): work that writes state the
 * signal does not cover takes `workshopAssetWorkWithDeadlineSignal`.
 *
 * One signal-taking call under a deadline on the running clock. The call's
 * signal aborts when the caller aborts (with the caller's reason) or when the
 * deadline interrupts it; the call's own rejection stays as raised, and an
 * expiry fails with the deadline's failure without waiting for a call that
 * ignores its signal.
 */
export function workshopAssetCallWithin<Result>(
  call: (signal: AbortSignal) => Promise<Result>,
  deadline: WorkshopAssetDeadline,
  { signal: callerSignal }: WorkshopAssetCallOptions = {},
): Effect.Effect<Result, unknown> {
  const { operation, durationMs } = deadline;
  const expired = expiryOf(deadline);
  return portStep((signal) => call(callerSignal === undefined ? signal : AbortSignal.any([callerSignal, signal]))).pipe(
    Effect.timeoutOrElse({
      duration: Duration.millis(durationMs),
      orElse: () => Effect.fail(expired()),
    }),
    Effect.withSpan(`assets.${operation}`),
  );
}

/**
 * Runs `work` with a signal that aborts with the deadline's failure when the
 * deadline passes on the running clock, or with the caller's reason when the
 * caller aborts, and waits for the work to finish: work that also settles
 * state the signal does not cover (a transaction beside a storage call) is
 * never abandoned half-way, it only sees the abort at its next signal-taking
 * call or check, and whatever runs after it starts only once it has stopped.
 * The deadline timer is released when the work ends.
 */
export function workshopAssetWorkWithDeadlineSignal<Result>(
  work: (signal: AbortSignal) => Effect.Effect<Result, unknown>,
  deadline: WorkshopAssetDeadline,
  { signal: callerSignal }: WorkshopAssetCallOptions = {},
): Effect.Effect<Result, unknown> {
  const { operation, durationMs } = deadline;
  return withDeadlineSignal(durationMs, expiryOf(deadline), (signal) => (
    work(callerSignal === undefined ? signal : AbortSignal.any([callerSignal, signal]))
  )).pipe(Effect.withSpan(`assets.${operation}`));
}
