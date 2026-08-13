import 'server-only';

import * as Sentry from '@sentry/nextjs';
import type { Instrumentation } from 'next';

import { readWorkshopSentryDsn } from '@/platform/observability';
import {
  configureWorkshopServerObservability,
  reportWorkshopServerFailure,
} from '@/platform/observability/server';
import { sanitizeWorkshopSentryEvent } from '@/platform/observability';
import type { WorkshopFailureContext } from '@/platform/observability';
import { installWorkshopFailureReporter } from '@/platform/observability/server';

let sentryEnabled = false;

export function registerWorkshopObservability(): void {
  installWorkshopFailureReporter((error, context) => (
    reportWorkshopServerFailure(error, 'next-node', context)
  ));
  const dsn = readWorkshopSentryDsn(process.env);
  sentryEnabled = dsn !== null;
  if (dsn !== null) {
    Sentry.init({
      dsn,
      sendDefaultPii: false,
      tracesSampleRate: 0,
      enableLogs: false,
      beforeSend: sanitizeWorkshopSentryEvent,
      beforeBreadcrumb: () => null,
    });
  }
  configureWorkshopServerObservability(
    dsn === null ? {} : { sentry: Sentry },
  );
}

export const onWorkshopRequestError: Instrumentation.onRequestError = (
  error,
  request,
  context,
) => {
  const failure = reportWorkshopServerFailure(error, 'next-node', {
    level: 'error',
    boundary: 'next-request',
    subsystem: 'observability',
    operation: 'handle_next_request',
    method: request.method,
    routeType: context.routeType,
  });
  if (!sentryEnabled || failure === null) return;
  try {
    Sentry.withScope((scope) => {
      scope.setTag('workshop.failure_id', failure.failureId);
      scope.setContext('workshop', failure);
      Sentry.captureRequestError(error, request, context);
    });
  } catch {
    // Framework error reporting must never interfere with Next.js.
  }
};

export function reportWorkshopFailure(
  error: unknown,
  context: WorkshopFailureContext,
) {
  return reportWorkshopServerFailure(error, 'next-node', context);
}
