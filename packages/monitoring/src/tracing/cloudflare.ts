import 'server-only';

import { tracing } from 'cloudflare:workers';

export function traceOperation<Result>(
  name: string,
  operation: () => Promise<Result>,
): Promise<Result> {
  return tracing.enterSpan(name, async (span) => {
    try {
      return await operation();
    } catch (error) {
      span.setStatus({ code: 'error' });
      throw error;
    }
  });
}
