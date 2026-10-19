import 'server-only';

/**
 * Observe a fixed operation name until its promise settles, preserving its result
 * or original error. This entry neither classifies failures nor writes logs.
 */
export { traceOperation } from '#monitoring/tracing-provider';
