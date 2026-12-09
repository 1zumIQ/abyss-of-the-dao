import type * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import type * as Fiber from 'effect/Fiber';

import { causeReport, recordFailureSpans, type CauseReport } from '@daoyuan/effect-kit/failure';

/**
 * What runs an Effect for an imperative owner: `Effect.run*` in production and
 * a `ManagedRuntime` in tests (see `@daoyuan/effect-kit/testing`), which swaps
 * the clock. An owner takes one as an option and never calls `Effect.run*`
 * itself, so its time is controllable without patching globals.
 */
export type EffectRunner = Readonly<{
  runFork: <A, E>(effect: Effect.Effect<A, E>, options?: Effect.RunOptions) => Fiber.Fiber<A, E>;
  runPromiseExit: <A, E>(effect: Effect.Effect<A, E>, options?: Effect.RunOptions) => Promise<Exit.Exit<A, E>>;
  runSync: <A, E>(effect: Effect.Effect<A, E>) => A;
}>;

export const liveRunner: EffectRunner = {
  runFork: Effect.runFork,
  runPromiseExit: Effect.runPromiseExit,
  runSync: Effect.runSync,
};

export type RunPromiseOptions = Readonly<{
  /** Aborting interrupts the run; its finalizers complete before the Promise rejects. */
  signal?: AbortSignal;
  runner?: EffectRunner;
}>;

function interruption(signal: AbortSignal | undefined): unknown {
  if (signal?.aborted === true) return signal.reason;
  return new DOMException('The operation was interrupted.', 'AbortError');
}

/**
 * Runs an Effect for a caller that awaits a Promise. It rejects with the
 * failure as raised (class, `code` and `cause` intact), remembers the span
 * names for `readFailureSpans`, and reports interruption the way the platform
 * does: the signal's own reason, or an `AbortError`.
 */
export async function runPromise<A, E>(effect: Effect.Effect<A, E>, options: RunPromiseOptions = {}): Promise<A> {
  const { signal, runner = liveRunner } = options;
  const exit = await runner.runPromiseExit(effect, signal === undefined ? undefined : { signal });
  if (Exit.isSuccess(exit)) return exit.value;
  const report = causeReport(exit.cause);
  if (report.primary === undefined) throw interruption(signal);
  for (const failure of [report.primary, ...report.others]) recordFailureSpans(failure.error, failure.spans);
  throw report.primary.error;
}

export type ForkOptions = Readonly<{
  runner?: EffectRunner;
  /**
   * Receives a failure the forked work did not handle. The default raises it
   * as an uncaught error, so the runtime's global handler and its reporter see
   * it; background work never fails silently.
   */
  onFailure?: (report: CauseReport, cause: Cause.Cause<unknown>) => void;
}>;

function raiseUncaught(report: CauseReport): void {
  const error = report.primary?.error;
  if (typeof globalThis.reportError === 'function') globalThis.reportError(error);
  else queueMicrotask(() => { throw error; });
}

/**
 * Starts background work for an imperative owner and returns its fiber. The
 * owner keeps the fiber in a `Scope`, `FiberHandle`, `FiberSet` or `FiberMap`
 * when it must be able to stop it; interruption is silent, any other failure
 * reaches `onFailure`.
 */
export function fork<A, E>(effect: Effect.Effect<A, E>, options: ForkOptions = {}): Fiber.Fiber<A, E> {
  const { runner = liveRunner, onFailure = raiseUncaught } = options;
  const fiber = runner.runFork(effect);
  fiber.addObserver((exit) => {
    if (Exit.isSuccess(exit)) return;
    const report = causeReport(exit.cause);
    if (report.primary === undefined) return;
    for (const failure of [report.primary, ...report.others]) recordFailureSpans(failure.error, failure.spans);
    onFailure(report, exit.cause);
  });
  return fiber;
}
