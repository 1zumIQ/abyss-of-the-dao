import type { Instrumentation } from 'next';
import { reportWikiRequestFailure } from '@daoyuan/wiki-observability/server';
import { recordWikiDatasetRequestError } from '@/platform/catalog/request-error';

// No `register()`: vinext's `ensureInstrumentationRegistered` keeps its pending
// promise for the isolate and caches a rejection, so an async `register()` would
// strand every later request when the first one is canceled (#692). A future
// `register()` must stay synchronous or come with a vinext patch.

type RequestHeaders = Parameters<Instrumentation.onRequestError>[1]['headers'];

function readHeader(headers: RequestHeaders, name: string): string | undefined {
  const value = headers[name];
  return Array.isArray(value) ? value[0] : value;
}

/** Adapt Next request facts to the Wiki failure contract. */
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  const failureId = reportWikiRequestFailure(error, {
    method: request.method,
    path: request.path,
    routerKind: context.routerKind,
    routePath: context.routePath,
    routeType: context.routeType,
    renderSource: context.renderSource,
    rsc: readHeader(request.headers, 'rsc') === '1',
    prefetch: readHeader(request.headers, 'next-router-prefetch') === '1',
    rayId: readHeader(request.headers, 'cf-ray'),
  });
  // Unusable published bytes: an uncached, retryable 503 (see the Worker entry).
  recordWikiDatasetRequestError(error, failureId);
};
