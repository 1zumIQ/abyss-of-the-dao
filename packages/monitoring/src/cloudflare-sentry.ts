import 'server-only';

import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';
import { DAOYUAN_FAILURE_TAGS, isReportingEnvironment } from '@daoyuan/monitoring/failure-reference';
import { readInvocationFacts } from '@daoyuan/monitoring/invocation';
import type { CloudflareOptions } from '@sentry/cloudflare';
import { linkedErrorsIntegration } from '@sentry/core';
import { linkedErrorDataIntegration } from '@daoyuan/monitoring/sentry-error-data';

/**
 * Error-only Sentry for a Cloudflare Worker: error properties and causes, no
 * transactions, logs, breadcrumbs, trace propagation, default PII or inferred
 * user IP. Without a DSN, or in local development and tests, the SDK stays
 * disabled and installs nothing. Every event carries the isolate tag and the
 * `invocation` context: the operation it ran and the isolate's other
 * invocations in flight.
 */
export function cloudflareServerSentryOptions(
  dsn: string | null,
  options: Readonly<Pick<CloudflareOptions, 'environment' | 'beforeSend'>>,
): CloudflareOptions {
  return dsn === null || !isReportingEnvironment(options.environment)
    ? {
        enabled: false,
        sendClientReports: false,
        defaultIntegrations: false,
        skipOpenTelemetrySetup: true,
      }
    : {
        dsn,
        environment: options.environment,
        normalizeDepth: REPORTED_FAILURE_LIMITS.depth,
        maxValueLength: REPORTED_FAILURE_LIMITS.textLength,
        sendDefaultPii: false,
        sendClientReports: false,
        enableLogs: false,
        defaultIntegrations: false,
        integrations: [linkedErrorsIntegration({ limit: REPORTED_FAILURE_LIMITS.causes }), linkedErrorDataIntegration()],
        skipOpenTelemetrySetup: true,
        enableRpcTracePropagation: false,
        tracePropagationTargets: [],
        debug: false,
        spotlight: false,
        beforeSend: (event, hint) => {
          const invocation = readInvocationFacts();
          const identified = {
            ...event,
            tags: {
              ...event.tags,
              'daoyuan.runtime': 'cloudflare-worker',
              ...(invocation.isolateId === undefined ? {} : { [DAOYUAN_FAILURE_TAGS.isolateId]: invocation.isolateId }),
            },
            contexts: { ...event.contexts, invocation },
            // Relay otherwise attributes a JavaScript event without a user IP to
            // the sending connection: Cloudflare's egress, not an end user.
            sdk: { ...event.sdk, settings: { ...event.sdk?.settings, infer_ip: 'never' as const } },
          };
          return options.beforeSend === undefined ? identified : options.beforeSend(identified, hint);
        },
        beforeSendTransaction: () => null,
        beforeBreadcrumb: () => null,
      };
}
