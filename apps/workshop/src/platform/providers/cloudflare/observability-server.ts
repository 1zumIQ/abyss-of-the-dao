import 'server-only';

import * as Sentry from '@sentry/cloudflare';
import type { CloudflareOptions } from '@sentry/cloudflare';
import { env } from 'cloudflare:workers';
import type { Instrumentation } from 'next';

import type { WorkshopFailureContext } from '@/platform/observability';
import { readWorkshopSentryDsn } from '@/platform/observability';
import {
  configureWorkshopServerObservability,
  reportWorkshopServerFailure,
} from '@/platform/observability/server';
import { sanitizeWorkshopSentryEvent } from '@/platform/observability';
import { installWorkshopFailureReporter } from '@/platform/observability/server';

let sentryEnabled = false;

export function workshopCloudflareSentryOptions(
  environment: unknown,
): CloudflareOptions | undefined {
  const candidate = typeof environment === 'object' && environment !== null
    ? environment as Readonly<Record<string, string | undefined>>
    : {};
  const dsn = readWorkshopSentryDsn(candidate);
  sentryEnabled = dsn !== null;
  return dsn === null
    ? undefined
    : {
        dsn,
        sendDefaultPii: false,
        tracesSampleRate: 0,
        enableLogs: false,
        beforeSend: sanitizeWorkshopSentryEvent,
        beforeBreadcrumb: () => null,
      };
}

export function workshopCloudflareWorkflowSentryOptions(
  environment: CloudflareEnv,
): CloudflareOptions {
  return workshopCloudflareSentryOptions(environment) ?? { enabled: false };
}

export function registerWorkshopObservability(): void {
  installWorkshopFailureReporter((error, context) => (
    reportWorkshopServerFailure(error, 'cloudflare-worker', context)
  ));
  const dsn = readWorkshopSentryDsn(
    env as unknown as Readonly<Record<string, string | undefined>>,
  );
  sentryEnabled = dsn !== null;
  configureWorkshopServerObservability(
    dsn === null ? {} : { sentry: Sentry },
  );
}

export const onWorkshopRequestError: Instrumentation.onRequestError = (
  error,
  request,
  context,
) => {
  const failure = reportWorkshopServerFailure(error, 'cloudflare-worker', {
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
      Sentry.captureException(error);
    });
  } catch {
    // Vinext error reporting must never alter the fallback response.
  }
};

export function reportWorkshopFailure(
  error: unknown,
  context: WorkshopFailureContext,
) {
  return reportWorkshopServerFailure(error, 'cloudflare-worker', context);
}
