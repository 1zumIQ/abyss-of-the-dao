import 'server-only';

import * as Cause from 'effect/Cause';
import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import { dual } from 'effect/Function';
import * as Tracer from 'effect/Tracer';

import { causeReport, type CauseReport } from '@daoyuan/effect-kit/failure';
import { recordFailureSpans } from '@daoyuan/effect-kit/failure-spans';
import { runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import { recordFailurePhase, recordFailureRun } from '@daoyuan/monitoring/failure-phase';
import { startActiveTracedOperation } from '@daoyuan/monitoring/tracing';

export type ServerEffectOptions = Readonly<{
  /** Aborting interrupts the run; its finalizers complete before the Promise rejects. */
  signal?: AbortSignal;
  runner?: EffectRunner;
}>;

/** Keeps each failure's spans and kind, and the primary failure's related failures, for the reporters. */
function recordServerFailures({ primary, others }: CauseReport): void {
  if (primary === undefined) return;
  const related = others.filter((failure) => failure.error !== primary.error);
  recordFailureSpans(primary.error, primary.spans);
  recordFailureRun(primary.error, primary.kind, related.map((failure) => failure.error));
  for (const failure of related) {
    recordFailureSpans(failure.error, failure.spans);
    recordFailureRun(failure.error, failure.kind);
  }
}

/**
 * Runs server Effect code for a caller that awaits a Promise, such as a route
 * handler that maps the rejection with `mapAndReportWorkshopHttpFailure` or
 * a Wiki logger. Like `runPromise` from `@daoyuan/effect-kit/run`, it rejects
 * with the failure as raised and an interruption as the signal's reason or an
 * `AbortError`; it also keeps the run's other failures and the failure's kind
 * with the error, where the reporters read them.
 */
export function runServerEffect<A, E>(
  effect: Effect.Effect<A, E>,
  options: ServerEffectOptions = {},
): Promise<A> {
  return runPromise(effect, { ...options, recordFailures: recordServerFailures });
}

/**
 * For a boundary that settles every failure inside Effect, such as a step that
 * classifies it as retryable or terminal: a defect becomes a failure of the
 * same value, after its kind and the run's other failures are recorded as
 * `runServerEffect` records them. A classifier can then still tell a defect
 * from a declared failure with `readFailureKind`, and the reporter keeps the
 * other failures as `related`. A Cause without a defect passes through.
 */
export function failWithRecordedDefects<A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<A, unknown, R> {
  return Effect.catchCauseIf(self, Cause.hasDies, (cause) => Effect.suspend(() => {
    const report = causeReport(cause);
    recordServerFailures(report);
    return Effect.fail(report.primary?.error);
  }));
}

function recordPhase(cause: Cause.Cause<unknown>, phase: string, durationMs: number): void {
  const report = causeReport(cause);
  for (const failure of report.primary === undefined ? [] : [report.primary, ...report.others]) {
    recordFailurePhase(failure.error, phase, durationMs);
  }
}

/** The key Effect's fiber evaluates a primitive by, as `Tracer.EffectPrimitive` declares it. */
const EVALUATE = '~effect/Effect/evaluate';

/** The tracer each active-span tracer wraps, so nested phases replace the hook instead of stacking it. */
const baseTracers = new WeakMap<Tracer.Tracer, Tracer.Tracer>();

/**
 * The current tracer, with a `context` hook that evaluates every step of the
 * fiber inside `enter`, so what a step starts (a fetch, a trace span, an
 * inner phase) has the phase span as its parent.
 */
function activeSpanTracer(current: Tracer.Tracer, enter: <X>(work: () => X) => X): Tracer.Tracer {
  const base = baseTracers.get(current) ?? current;
  const baseContext = base.context;
  const active = Tracer.make({
    span: (options) => base.span(options),
    context: (primitive, fiber) => enter(() => (
      baseContext === undefined ? primitive[EVALUATE](fiber) : baseContext(primitive, fiber)
    )),
  });
  baseTracers.set(active, base);
  return active;
}

/**
 * The Effect form of `runFailurePhase`: runs `self` as a named phase, in the
 * caller's fiber, so interrupting the caller runs the phase's finalizers before
 * the caller goes on. A failure records the phase and its elapsed monotonic
 * time on the `Clock` (the first, deepest phase wins, as `readFailurePhase`
 * reads it); the phase is an Effect span, so `readFailureSpans` names it; and
 * it is a Cloudflare trace span and the invocation's running operation from
 * its start until its exit (`startActiveTracedOperation`). Expected rejections
 * and framework control flow leave the span status unset, as with
 * `traceOperation`; an interruption is not a failure.
 *
 * In a sampled trace the phase span is the active span while `self` runs: its
 * steps are evaluated inside the span's async context, so the trace spans,
 * subrequests and inner phases it starts are the phase's children. That costs
 * one context switch per step, in sampled invocations only; otherwise `self`
 * runs exactly as it would without a span.
 *
 * ```ts
 * const read = readCurrent(id).pipe(withFailurePhase('registry_current_read'));
 * ```
 */
export const withFailurePhase: {
  (phase: string): <A, E, R>(self: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>;
  <A, E, R>(self: Effect.Effect<A, E, R>, phase: string): Effect.Effect<A, E, R>;
} = dual(2, <A, E, R>(self: Effect.Effect<A, E, R>, phase: string): Effect.Effect<A, E, R> => (
  Effect.uninterruptibleMask((restore) => Effect.gen(function* () {
    const startedAt = yield* Clock.monotonicTimeNanos;
    const operation = startActiveTracedOperation(phase);
    const timed = self.pipe(
      Effect.onError((cause) => Effect.flatMap(
        Clock.monotonicTimeNanos,
        (endedAt) => Effect.sync(() => recordPhase(cause, phase, Number(endedAt - startedAt) / 1_000_000)),
      )),
      Effect.withSpan(phase),
    );
    const { enter } = operation;
    const run = enter === undefined
      ? timed
      : Effect.flatMap(Effect.tracer, (tracer) => Effect.withTracer(timed, activeSpanTracer(tracer, enter)));
    return yield* Effect.onExit(restore(run), (exit) => Effect.sync(() => {
      const failure = Exit.isFailure(exit) ? causeReport(exit.cause).primary : undefined;
      operation.end(failure === undefined ? undefined : { error: failure.error });
    }));
  }))
));
