import 'server-only';

import { captureException, withScope } from '@sentry/core';
import type { Instrumentation } from 'next';
import { readRuntimeFailureFacts } from '@daoyuan/monitoring/failure-phase';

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

/** Uncaught render and route-handler errors, which the framework turns into 500 responses. */
export const onWikiRequestError: Instrumentation.onRequestError = (error, request, context) => {
  logWikiServerFailure({
    event: 'wiki_request_failure',
    operation: 'handle_next_request',
    method: request.method,
    routerKind: context.routerKind,
    // Route patterns identify the handler without carrying OAuth query credentials.
    routePath: context.routePath,
    routeType: context.routeType,
    ...readRuntimeFailureFacts(error),
  }, error);
};
