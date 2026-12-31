import 'server-only';

import { AsyncResource } from 'node:async_hooks';

import type {
  ActiveOperationSpan,
  CapturedAsyncContext,
  OperationAttributes,
} from '#monitoring/control-flow';
import {
  startActiveOperationSpan,
  traceOperation as traceProviderOperation,
} from '#monitoring/tracing-provider';
import { enterInvocationOperation, runInvocationOperation } from '@daoyuan/monitoring/invocation';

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

function captureAsyncContext(): CapturedAsyncContext {
  const resource = new AsyncResource('daoyuan.operation-span');
  return {
    run: (work) => resource.runInAsyncScope(work),
    release: () => { resource.emitDestroy(); },
  };
}

/**
 * The invocation lists this operation as running until `end`. A sampled trace
 * also supplies `enter`, which runs work with the span active so the spans and
 * subrequests it starts are children of this span.
 */
export function startActiveTracedOperation(name: string, attributes?: OperationAttributes): ActiveOperationSpan {
  const leave = enterInvocationOperation(name);
  const span = startActiveOperationSpan(name, captureAsyncContext, attributes);
  return {
    ...(span.enter === undefined ? {} : { enter: span.enter }),
    end(failure, settled) {
      span.end(failure, settled);
      leave();
    },
  };
}

export {
  isFrameworkControlFlow,
  type ActiveOperationSpan,
  type OperationAttributes,
} from '#monitoring/control-flow';
