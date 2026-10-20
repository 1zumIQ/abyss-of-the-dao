import 'server-only';

import { captureException, withScope } from '@sentry/core';
import type { Instrumentation } from 'next';

/** A structured failure record; `exception` is the serialized original error. */
export type WikiServerFailureRecord = Readonly<Record<string, unknown> & {
  event: string;
  stage?: string;
  operation?: string;
}>;

/**
 * Writes one `console.error` failure record for Workers Logs and Issues and,
 * when it carries an exception, sends that original error to the server Sentry
 * client with the record as context. Without an initialized client (the
 * reporter is disabled, or the Vercel runtime) capture is a no-op.
 */
export function logWikiServerFailure(record: WikiServerFailureRecord, error?: unknown): void {
  try {
    console.error(JSON.stringify(record));
  } catch {
    // Diagnostics never replace the failing operation's response.
  }
  if (error === undefined) return;
  try {
    withScope((scope) => {
      scope.setTag('wiki.event', record.event);
      if (record.stage !== undefined) scope.setTag('wiki.stage', record.stage);
      if (record.operation !== undefined) scope.setTag('wiki.operation', record.operation);
      // The event's exception already holds the serialized `exception`.
      const context: Record<string, unknown> = { ...record };
      delete context.exception;
      scope.setContext('wiki', context);
      captureException(error);
    });
  } catch {
    // Diagnostics never replace the failing operation's response.
  }
}

/** Uncaught render and route-handler errors, which the framework turns into 500 responses. */
export const onWikiRequestError: Instrumentation.onRequestError = (error, request, context) => {
  try {
    withScope((scope) => {
      scope.setTag('wiki.operation', 'handle_next_request');
      // The route pattern only: a concrete path can carry OAuth codes in its query.
      scope.setContext('wiki', {
        method: request.method,
        routerKind: context.routerKind,
        routePath: context.routePath,
        routeType: context.routeType,
      });
      captureException(error);
    });
  } catch {
    // Error reporting never alters the fallback response.
  }
};
