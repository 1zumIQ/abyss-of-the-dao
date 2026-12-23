import 'server-only';

import * as Cause from 'effect/Cause';
import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import { dual } from 'effect/Function';
import * as Tracer from 'effect/Tracer';

import { causeReport, distinctFailures } from '@daoyuan/effect-kit/failure';
import { recordFailurePhase } from '@daoyuan/monitoring/failure-phase';
import { startActiveTracedOperation, type OperationAttributes } from '@daoyuan/monitoring/tracing';

/** Server steps take it from here with `withFailurePhase`; it runs in any runtime. */
export { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';

function recordPhase(cause: Cause.Cause<unknown>, phase: string, durationMs: number): void {
  for (const failure of distinctFailures(causeReport(cause))) {
    recordFailurePhase(failure.error, phase, durationMs);
  }
}

/** The attributes the work gave its phase's span with `Effect.annotateCurrentSpan`. */
function spanAttributes({ attributes }: Tracer.Span): OperationAttributes {
  return Object.fromEntries([...attributes].filter((entry): entry is [string, OperationAttributes[string]] => (
    ['string', 'number', 'boolean'].includes(typeof entry[1])
  )));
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
 * `traceOperation`; an interruption is not a failure. What the work states with
 * `Effect.annotateCurrentSpan`, such as the reason of a rejection it settles as
 * a value, becomes an attribute of the sampled trace span: fixed labels only,
 * as `OperationAttributes` requires.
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
    let settled: OperationAttributes | undefined;
    const keepAttributes = Effect.flatMap(Effect.orDie(Effect.currentSpan), (span) => Effect.sync(() => {
      settled = spanAttributes(span);
    }));
    const timed = self.pipe(
      Effect.onError((cause) => Effect.flatMap(
        Clock.monotonicTimeNanos,
        (endedAt) => Effect.sync(() => recordPhase(cause, phase, Number(endedAt - startedAt) / 1_000_000)),
      )),
      Effect.onExit(() => (operation.enter === undefined ? Effect.void : keepAttributes)),
      Effect.withSpan(phase),
    );
    const { enter } = operation;
    const run = enter === undefined
      ? timed
      : Effect.flatMap(Effect.tracer, (tracer) => Effect.withTracer(timed, activeSpanTracer(tracer, enter)));
    return yield* Effect.onExit(restore(run), (exit) => Effect.sync(() => {
      const failure = Exit.isFailure(exit) ? causeReport(exit.cause).primary : undefined;
      operation.end(failure === undefined ? undefined : { error: failure.error }, settled);
    }));
  }))
));
