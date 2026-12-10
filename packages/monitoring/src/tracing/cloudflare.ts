import 'server-only';

import { tracing } from 'cloudflare:workers';

import {
  isFrameworkControlFlow,
  type ActiveOperationSpan,
  type CapturedAsyncContext,
  type OperationAttributes,
  type OperationSpan,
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
  return tracing.enterSpan(name, async (span) => {
    if (attributes !== undefined) span.setAttributes(attributes);
    try {
      return await operation();
    } catch (error) {
      recordFailure(span, error);
      throw error;
    }
  });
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
      return new Promise<void>((settle) => {
        state.active = { span, settle, frame };
      });
    });
  } catch {
    // Without tracing (outside an invocation) the work runs untraced; a span opened before the failure ends now.
    close(state);
  }
  return {
    ...(state.active === undefined ? {} : {
      enter: <X>(work: () => X): X => (state.active === undefined ? work() : state.active.frame.run(work)),
    }),
    end(failure) {
      const active = state.active;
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

/**
 * Opens a span that `end` closes, for work that is not one callback. It is not
 * the active span, so the work's own subrequests are not its children.
 */
export function startOperationSpan(name: string, attributes?: OperationAttributes): OperationSpan {
  let span: TraceSpan | undefined;
  try {
    span = tracing.startSpan(name);
    if (attributes !== undefined) span.setAttributes(attributes);
  } catch {
    span = undefined;
  }
  return {
    end(failure) {
      if (span === undefined) return;
      if (failure !== undefined) recordFailure(span, failure.error);
      try {
        span.end();
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Tracing never replaces the operation's own result.
      } catch {}
      span = undefined;
    },
  };
}
