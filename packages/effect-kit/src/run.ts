import type * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import type * as Fiber from 'effect/Fiber';

import { reportDefect } from '@daoyuan/effect-kit/defect';
import { causeReport, distinctFailures, type CauseReport } from '@daoyuan/effect-kit/failure';
import { recordFailureSpans } from '@daoyuan/effect-kit/failure-spans';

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
  /**
   * Keeps what a reporter reads with the run's failures before the Promise
   * rejects. The default remembers each failure's span names for
   * `readFailureSpans`; a server boundary also keeps the failure's kind.
   */
  recordFailures?: (report: CauseReport) => void;
}>;

function recordSpans(report: CauseReport): void {
  for (const failure of [report.primary, ...report.others]) {
    if (failure !== undefined) recordFailureSpans(failure.error, failure.spans);
  }
}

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
  const { signal, runner = liveRunner, recordFailures = recordSpans } = options;
  const exit = await runner.runPromiseExit(effect, signal === undefined ? undefined : { signal });
  if (Exit.isSuccess(exit)) return exit.value;
  const report = causeReport(exit.cause);
  if (report.primary === undefined) throw interruption(signal);
  recordFailures(report);
  throw report.primary.error;
}

export type ForkOptions = Readonly<{
  runner?: EffectRunner;
  /**
   * Receives a failure the forked work did not handle. The default raises
   * each of its failures, the primary and every other one (a finalizer that
   * failed too), as an uncaught error, so the runtime's global handler and its
   * reporter see them; background work never fails silently.
   */
  onFailure?: (report: CauseReport, cause: Cause.Cause<unknown>) => void;
}>;

function raiseUncaught(report: CauseReport): void {
  for (const failure of distinctFailures(report)) reportDefect(failure.error);
}

/**
 * An `onFailure` for background work whose joiners handle its declared
 * failures, such as a request several callers `Fiber.join`: each defect is
 * raised as an uncaught error, even beside a declared failure (a finalizer
 * that failed while the request did), and the declared failures stay with
 * the joiners.
 */
export function raiseDefects(report: CauseReport): void {
  for (const failure of distinctFailures(report)) {
    if (failure.kind === 'defect') reportDefect(failure.error);
  }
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
