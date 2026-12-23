import 'server-only';

import { captureException, captureMessage, withScope } from '@sentry/core';
import { readRenderDigest } from '@daoyuan/monitoring/failure-reference';
import { failureFingerprint } from '@daoyuan/monitoring/failure-grouping';
import {
  recordServerFailure,
  type ServerFailureFacts,
  type ServerFailureLevel,
  type ServerFailureRecord,
} from '@daoyuan/monitoring/failure-record';

import {
  isDownstreamRenderCancellation,
  readResponseLifecycle,
} from '@daoyuan/monitoring/response-lifecycle';

/**
 * The owner's facts of a Wiki failure record (`event`, `operation`, `stage`,
 * `reason`, `outcome` and its own facts). The record is the shared server
 * failure record of `@daoyuan/monitoring/failure-record`.
 */
export type WikiServerFailureRecord = ServerFailureFacts;

/**
 * Writes one failure record for Workers Logs and returns its ID. `level` alone
 * decides where it goes:
 *
 * - `error` (the default) is written to `console.error`, which opens a Workers
 *   Issue, and is sent to the server Sentry client: the supplied exception, or
 *   a message named after the event for a failure nothing threw, such as a
 *   refused provider response. A routine condition is never logged at it.
 * - `warning` is an expected condition or a failure that work recovered from,
 *   which operators count: it is written to `console.warn` and stays out of
 *   Sentry.
 *
 * The record is the shared server failure record: with an error it carries the
 * runtime facts, the failure phase and, when the owner names none, the
 * operation and stage of the error's Effect spans. Without an initialized
 * client (the reporter is disabled, or the Vercel runtime) capture is a no-op.
 * An error an owner already recorded at this level or above is neither written
 * nor sent again; its record's ID is returned.
 */
export function logWikiServerFailure(
  record: WikiServerFailureRecord,
  error?: unknown,
  level: ServerFailureLevel = 'error',
): string {
  const { failureId, record: failure } = recordServerFailure('wiki', record, error, level);
  if (level === 'error' && failure !== null) captureWikiFailure(failure, error);
  return failureId;
}

function captureWikiFailure(failure: ServerFailureRecord, error: unknown): void {
  try {
    withScope((scope) => {
      scope.setTag('wiki.event', failure.event);
      scope.setTag('wiki.failure_id', failure.failureId);
      if (failure.stage !== undefined) scope.setTag('wiki.stage', failure.stage);
      if (failure.operation !== undefined) scope.setTag('wiki.operation', failure.operation);
      // A Wiki reason such as `operation-failed` covers unrelated exceptions, so the
      // exception groups within the event, operation and stage that observed it.
      scope.setFingerprint(failureFingerprint({
        app: 'wiki',
        runtime: 'cloudflare-worker',
        owner: [failure.event, ...(failure.operation === undefined ? [] : [failure.operation])],
        fault: failure.fault,
        detail: [failure.stage],
      }));
      // The event's exception already holds the serialized `exception`.
      const context: Record<string, unknown> = { ...failure };
      delete context.exception;
      scope.setContext('wiki', context);
      if (error === undefined) captureMessage(failure.event, 'error');
      else captureException(error);
    });
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Sentry capture is the channel this failure would go through; when the SDK throws, the record is already logged and the response must not change.
  } catch {}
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
  };
  if (isDownstreamRenderCancellation(error)) {
    logWikiServerFailure({ event: 'wiki_request_canceled', ...record }, error, 'warning');
    return undefined;
  }
  return logWikiServerFailure({ event: 'wiki_request_failure', ...record }, error);
}
