import 'server-only';

import * as Sentry from '@sentry/cloudflare';
import type { CloudflareOptions } from '@sentry/cloudflare';
import { env } from 'cloudflare:workers';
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

export function workshopCloudflareSentryOptions(
  environment: unknown,
): CloudflareOptions {
  const candidate = typeof environment === 'object' && environment !== null
    ? environment as Readonly<Record<string, string | undefined>>
    : {};
  const dsn = readWorkshopSentryDsn(candidate);
  sentryEnabled = dsn !== null;
  return dsn === null
    ? {
        enabled: false,
        sendClientReports: false,
        defaultIntegrations: false,
        skipOpenTelemetrySetup: true,
      }
    : {
        dsn,
        environment: readWorkshopFailureEnvironment(candidate),
        normalizeDepth: WORKSHOP_SENTRY_NORMALIZE_DEPTH,
        maxValueLength: WORKSHOP_SENTRY_MAX_VALUE_LENGTH,
        sendDefaultPii: false,
        sendClientReports: false,
        enableLogs: false,
        defaultIntegrations: false,
        integrations: [Sentry.linkedErrorsIntegration(), Sentry.extraErrorDataIntegration({ depth: WORKSHOP_SENTRY_NORMALIZE_DEPTH })],
        skipOpenTelemetrySetup: true,
        enableRpcTracePropagation: false,
        tracePropagationTargets: [],
        debug: false,
        spotlight: false,
        beforeSend: sanitizeWorkshopSentryEvent,
        beforeSendTransaction: () => null,
        beforeBreadcrumb: () => null,
      };
}

export function workshopCloudflareWorkflowSentryOptions(
  environment: CloudflareEnv,
): CloudflareOptions {
  return workshopCloudflareSentryOptions(environment);
}

export function registerWorkshopObservability(): void {
  installWorkshopFailureReporter((error, context, request) => (
    reportWorkshopServerFailure(
      error,
      'cloudflare-worker',
      withProviderRequestId(context, request),
      readWorkshopFailureEnvironment(
        env as unknown as Readonly<Record<string, string | undefined>>,
      ),
    )
  ));
  const dsn = readWorkshopSentryDsn(
    env as unknown as Readonly<Record<string, string | undefined>>,
  );
  sentryEnabled = dsn !== null;
  configureWorkshopServerObservability(dsn === null ? {} : { sentry: Sentry });
}

export const onWorkshopRequestError: Instrumentation.onRequestError = (
  error,
  request,
  context,
) => {
  const runtimeEnvironment = env as unknown as Readonly<
    Record<string, string | undefined>
  >;
  const requestId = readWorkshopProviderRequestId(request);
  const failure = reportWorkshopServerFailure(error, 'cloudflare-worker', {
    level: 'error',
    boundary: 'next-request',
    subsystem: 'observability',
    operation: 'handle_next_request',
    method: request.method,
    routeType: context.routeType,
    ...(requestId === null ? {} : { requestId }),
  }, readWorkshopFailureEnvironment(runtimeEnvironment));
  if (!sentryEnabled || failure === null) return;
  try {
    Sentry.withScope((scope) => {
      scope.setTag('workshop.failure_id', failure.failureId);
      scope.setContext('workshop', failure);
      Sentry.captureException(error);
    });
  } catch {
    // Vinext error reporting must never alter the fallback response.
  }
};
