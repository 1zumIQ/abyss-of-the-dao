import 'server-only';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import type {
  ActiveOperationSpan,
  CapturedAsyncContext,
  OperationAttributes,
} from '#monitoring/control-flow';

/** No second tracing SDK; retain the same result and rejection contract. */
export function traceOperation<Result>(
  _name: string,
  operation: () => Promise<Result>,
  _attributes?: OperationAttributes,
): Promise<Result> {
  return runPromise(portStep(operation));
}

/** No span to make active: no `enter`, so the work runs where it is. */
export function startActiveOperationSpan(
  _name: string,
  _captureContext: () => CapturedAsyncContext,
  _attributes?: OperationAttributes,
): ActiveOperationSpan {
  return { end: () => undefined };
}
