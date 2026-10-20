import 'server-only';

import { SENTRY_MAX_VALUE_LENGTH, SENTRY_NORMALIZE_DEPTH } from '@daoyuan/monitoring/sentry';
import type { CloudflareOptions } from '@sentry/cloudflare';
import { extraErrorDataIntegration, linkedErrorsIntegration } from '@sentry/core';

/**
 * Error-only Sentry for a Cloudflare Worker: error properties and causes, no
 * transactions, logs, breadcrumbs, trace propagation or default PII. Without a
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
        integrations: [linkedErrorsIntegration(), extraErrorDataIntegration({ depth: SENTRY_NORMALIZE_DEPTH })],
        skipOpenTelemetrySetup: true,
        enableRpcTracePropagation: false,
        tracePropagationTargets: [],
        debug: false,
        spotlight: false,
        beforeSend: options.beforeSend,
        beforeSendTransaction: () => null,
        beforeBreadcrumb: () => null,
      };
}
