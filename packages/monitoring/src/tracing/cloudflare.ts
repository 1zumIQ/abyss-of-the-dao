import 'server-only';

import { tracing } from 'cloudflare:workers';

import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import {
  isFrameworkControlFlow,
  type ActiveOperationSpan,
  type CapturedAsyncContext,
  type OperationAttributes,
} from '#monitoring/control-flow';
import { isExpectedRejection } from '@daoyuan/monitoring/expected-rejection';
import { redactUrlQueries } from '@daoyuan/monitoring/redaction';

type TraceSpan = ReturnType<typeof tracing.startSpan>;

/** Marks the span failed with the error as raised, unless it is an expected rejection. */
function recordFailure(span: TraceSpan, error: unknown): void {
  if (isExpectedRejection(error) || isFrameworkControlFlow(error)) return;
  try {
    span.setStatus({ code: 'error' });
    span.recordException(error instanceof Error
      ? {
        name: error.name,
        message: redactUrlQueries(error.message),
        ...(error.stack === undefined ? {} : { stack: redactUrlQueries(error.stack) }),
      }
      : { message: redactUrlQueries(String(error)) });
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Tracing never replaces the operation's own error.
  } catch {}
}

export function traceOperation<Result>(
  name: string,
  operation: () => Promise<Result>,
  attributes?: OperationAttributes,
): Promise<Result> {
  return tracing.enterSpan(name, (span) => runPromise(Effect.sync(() => {
    if (attributes !== undefined) span.setAttributes(attributes);
  }).pipe(
    Effect.andThen(portStep(operation)),
    Effect.tapError((error) => Effect.sync(() => recordFailure(span, error))),
  )));
}

/**
 * Opens a span with `tracing.enterSpan` and keeps its async context
 * (`captureContext` runs inside the span), so work run through `enter` has
 * the span active. The span lasts until `end`. When
 * the invocation is not sampled, nothing the work starts is recorded, so the
 * span ends at once and has no `enter`; so does a span whose `enterSpan`
 * failed after opening it.
 */
export function startActiveOperationSpan(
  name: string,
  captureContext: () => CapturedAsyncContext,
  attributes?: OperationAttributes,
): ActiveOperationSpan {
  const state: { active?: ActiveSpan } = {};
  try {
    // `enterSpan` ends the span when the returned promise settles, at `end`.
    void tracing.enterSpan(name, (span) => {
      if (span.isTraced === false) return Promise.resolve();
      if (attributes !== undefined) span.setAttributes(attributes);
      // Captured inside the span: what runs in it starts its own spans as the span's children.
      const frame = captureContext();
      const ended = Deferred.makeUnsafe<void>();
      state.active = { span, settle: () => { Deferred.doneUnsafe(ended, Effect.void); }, frame };
      return runPromise(Deferred.await(ended));
    });
  } catch {
    // Without tracing (outside an invocation) the work runs untraced; a span opened before the failure ends now.
    close(state);
  }
  return {
    ...(state.active === undefined ? {} : {
      enter: <X>(work: () => X): X => (state.active === undefined ? work() : state.active.frame.run(work)),
    }),
    end(failure, settled) {
      const active = state.active;
      if (active !== undefined && settled !== undefined) active.span.setAttributes(settled);
      if (active !== undefined && failure !== undefined) recordFailure(active.span, failure.error);
      close(state);
    },
  };
}

type ActiveSpan = Readonly<{ span: TraceSpan; settle: () => void; frame: CapturedAsyncContext }>;

function close(state: { active?: ActiveSpan }): void {
  const active = state.active;
  if (active === undefined) return;
  state.active = undefined;
  active.settle();
  active.frame.release();
}
