import 'server-only';

/**
 * Observe a fixed operation name until its promise settles, preserving its result
 * or original error. A failed span records that exception with URL queries
 * redacted; this entry neither classifies failures nor writes logs, and expected
 * domain rejections and framework navigation leave the span status unset.
 */
export { traceOperation } from '#monitoring/tracing-provider';
export { isFrameworkControlFlow, type OperationAttributes } from '#monitoring/control-flow';
