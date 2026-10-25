import 'server-only';

import { captureException, withScope } from '@sentry/core';
import type { Instrumentation } from 'next';
import { readFailurePhase, readRuntimeFailureFacts } from '@daoyuan/monitoring/failure-phase';

import { isDownstreamRenderCancellation, readWikiResponseLifecycle } from '@/platform/observability/request-lifecycle';

/**
 * Response header carrying `failureId` on a Wiki 5xx. It is the header Auth
 * responses already use (`AUTH_FAILURE_ID_HEADER`), so one ID scheme serves
 * every Wiki owner.
 */
export const WIKI_FAILURE_ID_HEADER = 'X-DaoYuan-Failure-Id';

/** A structured failure record; `exception` is the serialized original error. */
export type WikiServerFailureRecord = Readonly<Record<string, unknown> & {
  event: string;
  failureId?: string;
  stage?: string;
  operation?: string;
}>;

/**
 * Writes one `console.error` failure record for Workers Logs and Issues and,
 * when it carries an exception, sends that original error to the server Sentry
 * client with the record as context. Without an initialized client (the
 * reporter is disabled, or the Vercel runtime) capture is a no-op.
 */
export function logWikiServerFailure(record: WikiServerFailureRecord, error?: unknown): string {
  const failure = { ...record, failureId: record.failureId ?? crypto.randomUUID() };
  try {
    console.error(JSON.stringify(failure));
  } catch {
    // Diagnostics never replace the failing operation's response.
  }
  if (error === undefined) return failure.failureId;
  try {
    withScope((scope) => {
      scope.setTag('wiki.event', record.event);
      scope.setTag('wiki.failure_id', failure.failureId);
      if (record.stage !== undefined) scope.setTag('wiki.stage', record.stage);
      if (record.operation !== undefined) scope.setTag('wiki.operation', record.operation);
      // Shared transport messages must not merge render, notification and Auth failures.
      scope.setFingerprint([
        '{{ default }}', 'wiki', 'cloudflare-worker', record.event,
        ...(record.operation === undefined ? [] : [record.operation]),
        ...(record.stage === undefined ? [] : [record.stage]),
      ]);
      // The event's exception already holds the serialized `exception`.
      const context: Record<string, unknown> = { ...failure };
      delete context.exception;
      scope.setContext('wiki', context);
      captureException(error);
    });
  } catch {
    // Diagnostics never replace the failing operation's response.
  }
  return failure.failureId;
}

type RequestHeaders = Parameters<Instrumentation.onRequestError>[1]['headers'];

function readHeader(headers: RequestHeaders, name: string): string | undefined {
  const value = headers[name];
  return Array.isArray(value) ? value[0] : value;
}

/** The requested pathname; queries and fragments may carry OAuth credentials. */
function requestPathname(path: string): string | undefined {
  try {
    return new URL(path, 'https://wiki.invalid').pathname;
  } catch {
    return undefined;
  }
}

/**
 * Uncaught render and route-handler errors. `responseStage` says whether the
 * response status had already been sent. The renderer's abort for a downstream
 * cancel of the render stream is recorded as a cancellation instead.
 */
export const onWikiRequestError: Instrumentation.onRequestError = (error, request, context) => {
  const record = {
    operation: 'handle_next_request',
    method: request.method,
    path: requestPathname(request.path),
    // Concrete paths and route patterns differ; both identify the failing render.
    routerKind: context.routerKind,
    routePath: context.routePath,
    routeType: context.routeType,
    renderSource: context.renderSource,
    rsc: readHeader(request.headers, 'rsc') === '1',
    prefetch: readHeader(request.headers, 'next-router-prefetch') === '1',
    rayId: readHeader(request.headers, 'cf-ray'),
    ...readWikiResponseLifecycle(),
    ...readRuntimeFailureFacts(error),
    ...readFailurePhase(error),
  };
  if (isDownstreamRenderCancellation(error)) {
    try {
      console.warn(JSON.stringify({ event: 'wiki_request_canceled', ...record }));
    } catch {
      // Diagnostics never replace the failing operation's response.
    }
    return;
  }
  logWikiServerFailure({ event: 'wiki_request_failure', ...record }, error);
};
