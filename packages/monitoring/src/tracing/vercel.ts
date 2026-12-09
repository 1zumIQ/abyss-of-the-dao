import 'server-only';

import type { OperationAttributes, OperationSpan } from '#monitoring/control-flow';

/** No second tracing SDK; retain the same result and rejection contract. */
export async function traceOperation<Result>(
  _name: string,
  operation: () => Promise<Result>,
  _attributes?: OperationAttributes,
): Promise<Result> {
  return operation();
}

export function startOperationSpan(_name: string, _attributes?: OperationAttributes): OperationSpan {
  return { end: () => undefined };
}
