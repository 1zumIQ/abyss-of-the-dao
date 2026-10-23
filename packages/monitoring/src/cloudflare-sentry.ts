import 'server-only';

import { SENTRY_MAX_VALUE_LENGTH, SENTRY_NORMALIZE_DEPTH } from '@daoyuan/monitoring/sentry';
import type { CloudflareOptions } from '@sentry/cloudflare';
import { linkedErrorsIntegration } from '@sentry/core';
import { linkedErrorDataIntegration } from '@daoyuan/monitoring/sentry-error-data';

/**
 * Error-only Sentry for a Cloudflare Worker: error properties and causes, no
 * transactions, logs, breadcrumbs, trace propagation, default PII or inferred
 * user IP. Without a
 * DSN the SDK stays disabled and installs nothing.
 */
export function cloudflareServerSentryOptions(
  dsn: string | null,
  options: Readonly<Pick<CloudflareOptions, 'environment' | 'beforeSend'>>,
): CloudflareOptions {
  return dsn === null
    ? {
        enabled: false,
        sendClientReports: false,
        defaultIntegrations: false,
        skipOpenTelemetrySetup: true,
      }
    : {
        dsn,
        environment: options.environment,
        normalizeDepth: SENTRY_NORMALIZE_DEPTH,
        maxValueLength: SENTRY_MAX_VALUE_LENGTH,
        sendDefaultPii: false,
        sendClientReports: false,
        enableLogs: false,
        defaultIntegrations: false,
        integrations: [linkedErrorsIntegration(), linkedErrorDataIntegration()],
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
