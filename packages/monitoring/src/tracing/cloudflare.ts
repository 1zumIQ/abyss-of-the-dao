import 'server-only';

import { tracing } from 'cloudflare:workers';

import { isFrameworkControlFlow, type OperationAttributes, type OperationSpan } from '#monitoring/control-flow';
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
