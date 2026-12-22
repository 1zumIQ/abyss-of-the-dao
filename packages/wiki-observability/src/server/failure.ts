import 'server-only';

import { captureException, withScope } from '@sentry/core';
import { readFailurePhase, readRuntimeFailureFacts } from '@daoyuan/monitoring/failure-phase';
import { FAILURE_ID_HEADER, readRenderDigest } from '@daoyuan/monitoring/failure-reference';
import { failureFingerprint } from '@daoyuan/monitoring/failure-grouping';
import { recordServerFailure, type ServerFailureFacts } from '@daoyuan/monitoring/failure-record';

import {
  isDownstreamRenderCancellation,
  readResponseLifecycle,
} from '@daoyuan/monitoring/response-lifecycle';

/**
 * Response header carrying `failureId` on a Wiki 5xx: the shared DaoYuan
 * failure header that Auth, Workshop and the Notification Worker also send.
 */
export const WIKI_FAILURE_ID_HEADER = FAILURE_ID_HEADER;

/**
 * The owner's facts of a Wiki failure record (`event`, `operation`, `stage`,
 * `reason`, `outcome` and its own facts). The record is the shared server
 * failure record of `@daoyuan/monitoring/failure-record`.
 */
export type WikiServerFailureRecord = ServerFailureFacts;

/**
 * Writes one `console.error` failure record for Workers Logs and Issues and,
 * when it carries an exception, sends that original error to the server Sentry
 * client with the record as context. The record is the shared server failure
 * record: with an error it carries the runtime facts, the failure phase and,
 * when the owner names none, the operation and stage of the error's Effect
 * spans. Without an initialized client (the reporter is disabled, or the
 * Vercel runtime) capture is a no-op. An error an owner already recorded is
 * neither written nor sent again; its record's ID is returned.
 */
export function logWikiServerFailure(record: WikiServerFailureRecord, error?: unknown): string {
  const { failureId, record: failure } = recordServerFailure('wiki', record, error);
  if (error === undefined || failure === null) return failureId;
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
      captureException(error);
    });
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Sentry capture is the channel this failure would go through; when the SDK throws, the record is already logged and the response must not change.
  } catch {}
  return failureId;
}

/**
 * Writes one `console.warn` record: an expected or already-reported condition
 * that operators count in Workers Logs. It opens no Workers Issue and sends
 * nothing to Sentry.
 */
export function logWikiServerWarning(record: WikiServerFailureRecord): void {
  try {
    console.warn(JSON.stringify(record));
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- This warning write is the log channel itself; a console that throws has no channel left, and the operation's response must not change.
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
    // A warning takes no error, so its owner states what the error shows.
    logWikiServerWarning({
      event: 'wiki_request_canceled', ...record, ...readRuntimeFailureFacts(error), ...readFailurePhase(error),
    });
    return undefined;
  }
  return logWikiServerFailure({ event: 'wiki_request_failure', ...record }, error);
}
