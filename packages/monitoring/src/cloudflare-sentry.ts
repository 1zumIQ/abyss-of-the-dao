import 'server-only';

import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';
import { isReportingEnvironment } from '@daoyuan/monitoring/failure-reference';
import type { CloudflareOptions } from '@sentry/cloudflare';
import { linkedErrorsIntegration } from '@sentry/core';
import { linkedErrorDataIntegration } from '@daoyuan/monitoring/sentry-error-data';

/**
 * Error-only Sentry for a Cloudflare Worker: error properties and causes, no
 * transactions, logs, breadcrumbs, trace propagation, default PII or inferred
 * user IP. Without a DSN, or in local development and tests, the SDK stays
 * disabled and installs nothing.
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
          const identified = {
            ...event,
            tags: { ...event.tags, 'daoyuan.runtime': 'cloudflare-worker' },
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
