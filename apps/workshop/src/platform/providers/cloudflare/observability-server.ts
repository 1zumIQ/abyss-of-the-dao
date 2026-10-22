import 'server-only';

import { cloudflareServerSentryOptions } from '@daoyuan/monitoring/cloudflare-sentry';
import * as Sentry from '@sentry/cloudflare';
import type { CloudflareOptions } from '@sentry/cloudflare';
import { env } from 'cloudflare:workers';
import type { Instrumentation } from 'next';

import {
  readWorkshopFailureEnvironment,
  readWorkshopSentryDsn,
  sanitizeWorkshopSentryEvent,
  type WorkshopFailureContext,
} from '@/platform/observability';
import {
  configureWorkshopServerObservability,
  installWorkshopFailureReporter,
  reportWorkshopServerFailure,
} from '@/platform/observability/server';
import { readWorkshopRequestHeader } from '@/platform/providers/request-identity';
import { readWorkshopProviderRequestId } from './request-identity';

let sentryEnabled = false;
const REQUEST_DIAGNOSTIC_HEADERS = [
  'accept',
  'rsc',
  'next-router-prefetch',
  'next-router-segment-prefetch',
  'x-vinext-rsc-render-mode',
] as const;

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
  return cloudflareServerSentryOptions(dsn, {
    environment: readWorkshopFailureEnvironment(candidate),
    beforeSend: sanitizeWorkshopSentryEvent,
  });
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
      scope.setContext('next_request', {
        path: request.path.split(/[?#]/u, 1)[0],
        method: request.method,
        routerKind: context.routerKind,
        routePath: context.routePath,
        routeType: context.routeType,
        renderSource: context.renderSource ?? null,
        revalidateReason: context.revalidateReason ?? null,
        headers: Object.fromEntries(REQUEST_DIAGNOSTIC_HEADERS.flatMap((name) => {
          const value = readWorkshopRequestHeader(request, name);
          return value === null ? [] : [[name, value]];
        })),
      });
      Sentry.captureException(error);
    });
  } catch {
    // Vinext error reporting must never alter the fallback response.
  }
};
