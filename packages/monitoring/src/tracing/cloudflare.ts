import 'server-only';

import { tracing } from 'cloudflare:workers';

import { isFrameworkControlFlow, type OperationAttributes } from '#monitoring/control-flow';
import { isExpectedRejection } from '@daoyuan/monitoring/expected-rejection';
import { redactUrlQueries } from '@daoyuan/monitoring/redaction';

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
      if (!isExpectedRejection(error) && !isFrameworkControlFlow(error)) {
        span.setStatus({ code: 'error' });
        try {
          span.recordException(error instanceof Error
            ? {
              name: error.name,
              message: redactUrlQueries(error.message),
              ...(error.stack === undefined ? {} : { stack: redactUrlQueries(error.stack) }),
            }
            : { message: redactUrlQueries(String(error)) });
        } catch {
          // Tracing never replaces the operation's own error.
        }
      }
      throw error;
    }
  });
}
