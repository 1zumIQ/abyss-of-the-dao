import 'server-only';

import type { OperationAttributes } from '#monitoring/control-flow';
import { traceOperation as traceProviderOperation } from '#monitoring/tracing-provider';
import { runInvocationOperation } from '@daoyuan/monitoring/invocation';

/**
 * Observe a fixed operation name until its promise settles, preserving its result
 * or original error. A failed span records that exception with URL queries
 * redacted; this entry neither classifies failures nor writes logs, and expected
 * domain rejections and framework navigation leave the span status unset. The
 * operation is also listed as running in the current invocation, so a failure
 * or termination record names it without a sampled trace.
 */
export function traceOperation<Result>(
  name: string,
  operation: () => Promise<Result>,
  attributes?: OperationAttributes,
): Promise<Result> {
  return runInvocationOperation(name, () => traceProviderOperation(name, operation, attributes));
}
export { isFrameworkControlFlow, type OperationAttributes } from '#monitoring/control-flow';
