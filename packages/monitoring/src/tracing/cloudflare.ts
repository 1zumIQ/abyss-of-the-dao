import 'server-only';

import { tracing } from 'cloudflare:workers';

import { isFrameworkControlFlow, type OperationAttributes } from '#monitoring/control-flow';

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
      if (!isFrameworkControlFlow(error)) span.setStatus({ code: 'error' });
      throw error;
    }
  });
}
