import 'server-only';

import { captureException, withScope } from '@sentry/core';
import { readFailurePhase, readRuntimeFailureFacts } from '@daoyuan/monitoring/failure-phase';
import { createFailureId, FAILURE_ID_HEADER, readRenderDigest } from '@daoyuan/monitoring/failure-reference';

import {
  isDownstreamRenderCancellation,
  readResponseLifecycle,
} from '@daoyuan/monitoring/response-lifecycle';

/**
 * Response header carrying `failureId` on a Wiki 5xx: the shared DaoYuan
 * failure header that Auth, Workshop and the Notification Worker also send.
 */
export const WIKI_FAILURE_ID_HEADER = FAILURE_ID_HEADER;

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
  const failure = { ...record, failureId: record.failureId ?? createFailureId() ?? crypto.randomUUID() };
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

/**
 * Writes one `console.warn` record: an expected or already-reported condition
 * that operators count in Workers Logs. It opens no Workers Issue and sends
 * nothing to Sentry.
 */
export function logWikiServerWarning(record: WikiServerFailureRecord): void {
  try {
    console.warn(JSON.stringify(record));
  } catch {
    // Diagnostics never replace the operation's response.
  }
}

type WikiRequestFailureContext = Readonly<{
  method: string;
  path: string;
  routerKind: string;
  routePath: string;
  routeType: string;
  renderSource?: string;
  rsc: boolean;
  prefetch: boolean;
  rayId?: string;
}>;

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
 * response status had already been sent, and `renderDigest` is the digest the
 * browser's error screen shows for a server-rendered error. The renderer's
 * abort for a downstream cancel of the render stream is recorded as a
 * cancellation instead. Returns the failure ID of the record, or undefined for
 * a cancellation.
 */
export function reportWikiRequestFailure(
  error: unknown,
  context: WikiRequestFailureContext,
): string | undefined {
  const record = {
    operation: 'handle_next_request',
    method: context.method,
    path: requestPathname(context.path),
    // Concrete paths and route patterns differ; both identify the failing render.
    routerKind: context.routerKind,
    routePath: context.routePath,
    routeType: context.routeType,
    renderSource: context.renderSource,
    rsc: context.rsc,
    prefetch: context.prefetch,
    rayId: context.rayId,
    renderDigest: readRenderDigest(error) ?? undefined,
    ...readResponseLifecycle(),
    ...readRuntimeFailureFacts(error),
    ...readFailurePhase(error),
  };
  if (isDownstreamRenderCancellation(error)) {
    logWikiServerWarning({ event: 'wiki_request_canceled', ...record });
    return undefined;
  }
  return logWikiServerFailure({ event: 'wiki_request_failure', ...record }, error);
}
