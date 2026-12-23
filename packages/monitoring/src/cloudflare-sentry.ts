import 'server-only';

import { isReturnedToCaller } from '@daoyuan/monitoring/entry';
import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';
import { DAOYUAN_FAILURE_TAGS, isReportingEnvironment } from '@daoyuan/monitoring/failure-reference';
import { readInvocationFacts } from '@daoyuan/monitoring/invocation';
import type { CloudflareOptions } from '@sentry/cloudflare';
import { linkedErrorsIntegration } from '@sentry/core';
import { linkedErrorDataIntegration } from '@daoyuan/monitoring/sentry-error-data';
import { ERROR_ONLY_SENTRY_OPTIONS } from '@daoyuan/monitoring/sentry-collection';

/**
 * Error-only Sentry for a Cloudflare Worker: error properties and causes, no
 * spans, Logs, Metrics, breadcrumbs, trace propagation, request data, user
 * data or inferred user IP (`ERROR_ONLY_SENTRY_OPTIONS`). Without a DSN, or in
 * local development and tests, the SDK stays disabled and installs nothing.
 * Every event carries the isolate tag and the `invocation` context: the
 * operation it ran and the isolate's other invocations in flight.
 *
 * Each invocation builds its own client, as in SDK 10. SDK 11 would otherwise
 * keep the isolate's first client, and with it the first entry's options,
 * while entries differ: an app's entrypoints and Durable Objects drop the
 * failures they return to their caller, which its other entries report.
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
        // Deprecated for SDK 12, which always caches the client; see the comment above.
        cacheClient: false,
      }
    : {
        dsn,
        environment: options.environment,
        normalizeDepth: REPORTED_FAILURE_LIMITS.depth,
        maxValueLength: REPORTED_FAILURE_LIMITS.textLength,
        ...ERROR_ONLY_SENTRY_OPTIONS,
        defaultIntegrations: false,
        integrations: [linkedErrorsIntegration({ limit: REPORTED_FAILURE_LIMITS.causes }), linkedErrorDataIntegration()],
        // Deprecated for SDK 12, which always caches the client; see the comment above.
        cacheClient: false,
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
        beforeBreadcrumb: () => null,
      };
}

/** An entry's Sentry options, built from the Worker's environment. */
export type CloudflareSentryOptions = (environment: unknown) => CloudflareOptions;

/**
 * The Sentry options of an entrypoint or Durable Object: a failure that goes
 * back to the caller owning the operation, which reports it (an entrypoint
 * method or fetch, an object's RPC method), drops the event the SDK captures
 * for it (`handled: false`, with no record or failure ID). Reports the entry
 * makes itself are sent as before.
 */
export function callerReportedSentryOptions(options: CloudflareSentryOptions): CloudflareSentryOptions {
  return (environment) => {
    const base = options(environment);
    return {
      ...base,
      beforeSend: (event, hint) => (isReturnedToCaller(hint.originalException) || base.beforeSend === undefined
        ? null
        : base.beforeSend(event, hint)),
    };
  };
}
