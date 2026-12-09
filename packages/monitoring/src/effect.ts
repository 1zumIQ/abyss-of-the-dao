import 'server-only';

import type * as Cause from 'effect/Cause';
import * as Clock from 'effect/Clock';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import { dual } from 'effect/Function';

import { causeReport, recordFailureSpans, type CauseFailure } from '@daoyuan/effect-kit/failure';
import { liveRunner, type EffectRunner } from '@daoyuan/effect-kit/run';
import { recordFailurePhase, recordFailureRun, type FailureKind } from '@daoyuan/monitoring/failure-phase';
import { traceOperation } from '@daoyuan/monitoring/tracing';

/**
 * The bridge between server Effect code and the failure reporters. A failed
 * run becomes the input the existing reporters take: the primary failure as
 * raised, its kind, the operation and stage its spans name, and the run's
 * other failures attached to it, so its record carries them as `related`.
 * Interruption is never a failure and is never reported.
 */

/** One failure of an Effect run, as a reporter receives it. */
export type EffectFailure = Readonly<{
  /** The value as raised: `instanceof`, `code` and `cause` still apply. */
  error: unknown;
  /** `failure` was declared in the error channel; `defect` was not. */
  kind: FailureKind;
  /** `Effect.fn` and `Effect.withSpan` names around it, innermost first. */
  spans: readonly string[];
  /** The outermost span: the operation, when the owner names none. */
  operation?: string;
  /** The innermost span: the deepest known stage. */
  stage?: string;
}>;

export type EffectFailureReport = Readonly<{
  /** The failure a Promise boundary throws: declared failures before defects. */
  primary: EffectFailure;
  /** Every other failure of the same run, such as a finalizer that failed too. */
  others: readonly EffectFailure[];
}>;

function describe(failure: CauseFailure): EffectFailure {
  const operation = failure.spans.at(-1);
  const stage = failure.spans[0];
  return {
    error: failure.error,
    kind: failure.kind,
    spans: failure.spans,
    ...(operation === undefined ? {} : { operation }),
    ...(stage === undefined ? {} : { stage }),
  };
}

/**
 * Flattens a failed run for reporting, or `undefined` when it was only
 * interrupted. Every failure keeps its span names (`readFailureSpans`) and its
 * kind (`readFailureKind`); the primary failure keeps the others, which
 * `serializeFailure` adds to its record as `related`.
 */
export function effectFailureReport<E>(cause: Cause.Cause<E>): EffectFailureReport | undefined {
  const report = causeReport(cause);
  if (report.primary === undefined) return undefined;
  const others = report.others.filter((failure) => failure.error !== report.primary!.error);
  recordFailureRun(report.primary.error, report.primary.kind, others.map((failure) => failure.error));
  for (const failure of [report.primary, ...others]) {
    recordFailureSpans(failure.error, failure.spans);
    recordFailureRun(failure.error, failure.kind);
  }
  return { primary: describe(report.primary), others: others.map(describe) };
}

function interruption(signal: AbortSignal | undefined): unknown {
  if (signal?.aborted === true) return signal.reason;
  return new DOMException('The operation was interrupted.', 'AbortError');
}

export type ServerEffectOptions = Readonly<{
  /** Aborting interrupts the run; its finalizers complete before the Promise rejects. */
  signal?: AbortSignal;
  runner?: EffectRunner;
}>;

/**
 * Runs server Effect code for a caller that awaits a Promise, such as a route
 * handler that maps the rejection with `mapAndReportWorkshopHttpFailure` or
 * a Wiki logger. Like `runPromise` from `@daoyuan/effect-kit/run`, it rejects
 * with the failure as raised and an interruption as the signal's reason or an
 * `AbortError`; it also keeps the run's other failures and the failure's kind
 * with the error, where the reporters read them.
 */
export async function runServerEffect<A, E>(
  effect: Effect.Effect<A, E>,
  options: ServerEffectOptions = {},
): Promise<A> {
  const { signal, runner = liveRunner } = options;
  const exit = await runner.runPromiseExit(effect, signal === undefined ? undefined : { signal });
  if (Exit.isSuccess(exit)) return exit.value;
  const report = effectFailureReport(exit.cause);
  if (report === undefined) throw interruption(signal);
  throw report.primary.error;
}

function recordPhase(cause: Cause.Cause<unknown>, phase: string, durationMs: number): void {
  const report = causeReport(cause);
  for (const failure of report.primary === undefined ? [] : [report.primary, ...report.others]) {
    recordFailurePhase(failure.error, phase, durationMs);
  }
}

/**
 * The Effect form of `runFailurePhase`: runs `self` as a named phase. A
 * failure records the phase and its elapsed time on the `Clock` (the first,
 * deepest phase wins, as `readFailurePhase` reads it); the phase is an Effect
 * span, so `readFailureSpans` names it; and it runs inside `traceOperation`,
 * so it is a Cloudflare trace span and is listed as the invocation's running
 * operation. Expected rejections and framework control flow leave the span
 * status unset, as with `traceOperation`.
 *
 * ```ts
 * const read = readCurrent(id).pipe(withFailurePhase('registry_current_read'));
 * ```
 */
export const withFailurePhase: {
  (phase: string): <A, E, R>(self: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>;
  <A, E, R>(self: Effect.Effect<A, E, R>, phase: string): Effect.Effect<A, E, R>;
} = dual(2, <A, E, R>(self: Effect.Effect<A, E, R>, phase: string): Effect.Effect<A, E, R> => {
  const timed = Effect.flatMap(Clock.currentTimeMillis, (startedAt) => self.pipe(
    Effect.onError((cause) => Effect.flatMap(
      Clock.currentTimeMillis,
      (endedAt) => Effect.sync(() => recordPhase(cause, phase, endedAt - startedAt)),
    )),
  )).pipe(Effect.withSpan(phase));
  return Effect.flatMap(Effect.context<R>(), (services) => Effect.flatten(Effect.promise((signal) => {
    let exit: Exit.Exit<A, E> | undefined;
    // `traceOperation` is a callback around a Promise: the phase runs as a
    // nested fiber with this fiber's services, so its clock and services stay
    // the caller's, and interrupting the caller interrupts it.
    return traceOperation(phase, async () => {
      exit = await Effect.runPromiseExitWith(services)(timed, { signal });
      const failure = Exit.isFailure(exit) ? causeReport(exit.cause).primary : undefined;
      // The span records the failure as raised.
      if (failure !== undefined) throw failure.error;
    }).then(
      () => exit!,
      (error: unknown) => exit ?? Exit.die(error),
    );
  })));
});

/**
 * Work an invocation starts and does not wait for, such as a cache write after
 * the response: it runs on after the invocation's main Effect ends, and the
 * runtime keeps the invocation alive until it settles (`ctx.waitUntil`).
 */
export class WorkerBackground extends Context.Service<WorkerBackground, {
  readonly run: (work: Effect.Effect<void, unknown>) => Effect.Effect<void>;
}>()('@daoyuan/monitoring/effect/WorkerBackground') {}

/** The part of a Worker `ExecutionContext` an invocation's background work needs. */
export type InvocationLifetime = Readonly<{ waitUntil: (promise: Promise<unknown>) => void }>;

export type InvocationEffectOptions<A, E> = Readonly<{
  context: InvocationLifetime;
  /**
   * Maps a declared failure to the invocation's result, such as a failure
   * response, and reports it the way its owner decides. A declared failure is
   * not a defect.
   */
  onFailure: (error: E, report: EffectFailureReport) => A | Promise<A>;
  /**
   * Reports a defect and maps it to a result. Without it the defect rejects
   * as raised, for the entry point's own reporting.
   */
  onDefect?: (report: EffectFailureReport) => A | Promise<A>;
  /** Reports a failure of background work, which no caller sees. */
  onBackgroundFailure: (report: EffectFailureReport) => void;
  signal?: AbortSignal;
  runner?: EffectRunner;
}>;

/**
 * Runs the Effect of one Worker invocation. Its background work, started
 * through `WorkerBackground`, is tied to `ctx.waitUntil` and reported when it
 * fails; a declared failure goes to `onFailure`, a defect to `onDefect` or out
 * as raised; interruption rejects as an `AbortError` or the signal's reason.
 *
 * ```ts
 * export const GET = (request: Request) => runInvocationEffect(readPackage(request), {
 *   context: getCloudflareContext().ctx,
 *   onFailure: (error) => mapAndReportWorkshopHttpFailure(error, 'registry', 'read_package', mapRegistryError, request),
 *   onBackgroundFailure: ({ primary }) => reportWorkshopFailure(primary.error, { … }),
 * });
 * ```
 */
export async function runInvocationEffect<A, E>(
  effect: Effect.Effect<A, E, WorkerBackground>,
  options: InvocationEffectOptions<A, E>,
): Promise<A> {
  const { context, signal, runner = liveRunner } = options;
  const background = WorkerBackground.of({
    run: (work) => Effect.sync(() => {
      const fiber = runner.runFork(work);
      context.waitUntil(new Promise<void>((resolve) => {
        fiber.addObserver((exit) => {
          const report = Exit.isFailure(exit) ? effectFailureReport(exit.cause) : undefined;
          try {
            if (report !== undefined) options.onBackgroundFailure(report);
          } catch {
            // Reporting never fails the invocation it describes.
          }
          resolve();
        });
      }));
    }),
  });
  const exit = await runner.runPromiseExit(
    Effect.provideService(effect, WorkerBackground, background),
    signal === undefined ? undefined : { signal },
  );
  if (Exit.isSuccess(exit)) return exit.value;
  const report = effectFailureReport(exit.cause);
  if (report === undefined) throw interruption(signal);
  if (report.primary.kind === 'failure') return options.onFailure(report.primary.error as E, report);
  if (options.onDefect !== undefined) return options.onDefect(report);
  throw report.primary.error;
}
