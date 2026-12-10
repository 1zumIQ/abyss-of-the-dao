import 'server-only';

import { AsyncResource } from 'node:async_hooks';

import type {
  ActiveOperationSpan,
  CapturedAsyncContext,
  OperationAttributes,
  OperationSpan,
} from '#monitoring/control-flow';
import {
  startActiveOperationSpan,
  startOperationSpan,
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
/**
 * The manual form of `traceOperation`, for work that is not one callback, such
 * as an Effect phase: the span and the invocation's running operation last
 * until `end`, which records a failure as `traceOperation` does. The span is
 * not made active, so the work's subrequests are siblings, not children.
 */
export function startTracedOperation(name: string, attributes?: OperationAttributes): OperationSpan {
  const leave = enterInvocationOperation(name);
  const span = startOperationSpan(name, attributes);
  return {
    end(failure) {
      span.end(failure);
      leave();
    },
  };
}

function captureAsyncContext(): CapturedAsyncContext {
  const resource = new AsyncResource('daoyuan.operation-span');
  return {
    run: (work) => resource.runInAsyncScope(work),
    release: () => { resource.emitDestroy(); },
  };
}

/**
 * `startTracedOperation` for work that can run inside its span: while this
 * invocation is traced, `enter` runs work with the span active, so the spans
 * and subrequests it starts are the span's children; without a sampled trace
 * there is no `enter`. The invocation lists the operation as running either
 * way, until `end`.
 */
export function startActiveTracedOperation(name: string, attributes?: OperationAttributes): ActiveOperationSpan {
  const leave = enterInvocationOperation(name);
  const span = startActiveOperationSpan(name, captureAsyncContext, attributes);
  return {
    ...(span.enter === undefined ? {} : { enter: span.enter }),
    end(failure) {
      span.end(failure);
      leave();
    },
  };
}

export {
  isFrameworkControlFlow,
  type ActiveOperationSpan,
  type OperationAttributes,
  type OperationSpan,
} from '#monitoring/control-flow';
