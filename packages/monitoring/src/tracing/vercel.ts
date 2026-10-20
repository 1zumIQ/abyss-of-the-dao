import 'server-only';

import type { OperationAttributes } from '#monitoring/control-flow';

/** No second tracing SDK; retain the same result and rejection contract. */
export async function traceOperation<Result>(
  _name: string,
  operation: () => Promise<Result>,
  _attributes?: OperationAttributes,
): Promise<Result> {
  return operation();
}
