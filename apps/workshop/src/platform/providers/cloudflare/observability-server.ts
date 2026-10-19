import 'server-only';

import * as Sentry from '@sentry/cloudflare';
import type { CloudflareOptions } from '@sentry/cloudflare';
import { env, tracing } from 'cloudflare:workers';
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
  configureWorkshopServerObservability({
    ...(dsn === null ? {} : { sentry: Sentry }),
    withFailureContext: (failure, write) => tracing.enterSpan(
      `workshop.failure: ${failure.subsystem}.${failure.operation}`,
      (span) => {
        span.setAttributes({
          'workshop.failure.summary': `Workshop ${failure.subsystem}.${failure.operation}: ${failure.error.code ?? failure.httpCode ?? failure.error.kind}`,
          'workshop.failure_id': failure.failureId,
          'workshop.action_id': failure.actionId,
          'workshop.request_id': failure.requestId,
          'workshop.environment': failure.environment,
          'workshop.failure.level': failure.level,
          'workshop.boundary': failure.boundary,
          'workshop.subsystem': failure.subsystem,
          'workshop.operation': failure.operation,
          'workshop.failure.kind': failure.error.kind,
          'workshop.failure.phase': failure.error.phase,
          'workshop.failure.classification': failure.error.classification,
          'workshop.failure.code': failure.error.code,
          'workshop.failure.reason': failure.error.reason,
          'workshop.failure.field': failure.error.field,
          'workshop.failure.duration_ms': failure.error.durationMs,
          'workshop.failure.provider_status': failure.error.providerStatus,
          'workshop.failure.retryable': failure.retryable ?? failure.error.retryable,
          'workshop.failure.http_status': failure.httpStatus,
          'workshop.failure.http_code': failure.httpCode,
          'workshop.failure.method': failure.method,
          'workshop.failure.route_type': failure.routeType,
        });
        write();
      },
    ),
  });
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
