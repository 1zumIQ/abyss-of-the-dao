import 'server-only';

import type {
  ActiveOperationSpan,
  CapturedAsyncContext,
  OperationAttributes,
  OperationSpan,
} from '#monitoring/control-flow';

/** No second tracing SDK; retain the same result and rejection contract. */
export async function traceOperation<Result>(
  _name: string,
  operation: () => Promise<Result>,
  _attributes?: OperationAttributes,
): Promise<Result> {
  return operation();
}

/** No span to make active: no `enter`, so the work runs where it is. */
export function startActiveOperationSpan(
  _name: string,
  _captureContext: () => CapturedAsyncContext,
  _attributes?: OperationAttributes,
): ActiveOperationSpan {
  return { end: () => undefined };
}

export function startOperationSpan(_name: string, _attributes?: OperationAttributes): OperationSpan {
  return { end: () => undefined };
}
