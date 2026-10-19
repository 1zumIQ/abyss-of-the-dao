import 'server-only';

import * as Sentry from '@sentry/nextjs';
import type { Instrumentation } from 'next';

import {
  readWorkshopFailureEnvironment,
  readWorkshopSentryDsn,
  sanitizeWorkshopSentryEvent,
  WORKSHOP_SENTRY_NORMALIZE_DEPTH,
  WORKSHOP_SENTRY_MAX_VALUE_LENGTH,
  type WorkshopFailureContext,
} from '@/platform/observability';
import {
  configureWorkshopServerObservability,
  installWorkshopFailureReporter,
  reportWorkshopServerFailure,
} from '@/platform/observability/server';
import { readWorkshopProviderRequestId } from './request-identity';

let sentryEnabled = false;

function withProviderRequestId(
  context: WorkshopFailureContext,
  request?: Request,
): WorkshopFailureContext {
  if (context.requestId !== undefined || request === undefined) return context;
  const requestId = readWorkshopProviderRequestId(request);
  return requestId === null ? context : { ...context, requestId };
}

export function registerWorkshopObservability(): void {
  installWorkshopFailureReporter((error, context, request) => (
    reportWorkshopServerFailure(
      error,
      'next-node',
      withProviderRequestId(context, request),
      readWorkshopFailureEnvironment(process.env),
    )
  ));
  const dsn = readWorkshopSentryDsn(process.env);
  sentryEnabled = false;
  if (dsn !== null) {
    try {
      Sentry.init({
        dsn,
        environment: readWorkshopFailureEnvironment(process.env),
        normalizeDepth: WORKSHOP_SENTRY_NORMALIZE_DEPTH,
        maxValueLength: WORKSHOP_SENTRY_MAX_VALUE_LENGTH,
        sendDefaultPii: false,
        sendClientReports: false,
        enableLogs: false,
        defaultIntegrations: false,
        integrations: [Sentry.linkedErrorsIntegration(), Sentry.extraErrorDataIntegration({ depth: WORKSHOP_SENTRY_NORMALIZE_DEPTH })],
        skipOpenTelemetrySetup: true,
        tracePropagationTargets: [],
        beforeSend: sanitizeWorkshopSentryEvent,
        beforeSendTransaction: () => null,
        beforeBreadcrumb: () => null,
      });
      sentryEnabled = true;
    } catch {
      // Observability initialization must not prevent Next.js startup.
    }
  }
  configureWorkshopServerObservability(
    sentryEnabled ? { sentry: Sentry } : {},
  );
}

export const onWorkshopRequestError: Instrumentation.onRequestError = (
  error,
  request,
  context,
) => {
  const requestId = readWorkshopProviderRequestId(request);
  const failure = reportWorkshopServerFailure(error, 'next-node', {
    level: 'error',
    boundary: 'next-request',
    subsystem: 'observability',
    operation: 'handle_next_request',
    method: request.method,
    routeType: context.routeType,
    ...(requestId === null ? {} : { requestId }),
  }, readWorkshopFailureEnvironment(process.env));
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
