import type { ErrorEvent } from '@sentry/core';
import { redactSentryEventUrlQueries, sentryRuntimeFailureKind } from '@daoyuan/monitoring/sentry';

/** Wiki and Workshop share the Sentry project; the tag separates their events. */
export function sanitizeWikiSentryEvent(event: ErrorEvent): ErrorEvent {
  const runtimeFailure = sentryRuntimeFailureKind(event);
  return redactSentryEventUrlQueries({
    ...event,
    ...(runtimeFailure === undefined || event.fingerprint === undefined ? {} : {
      fingerprint: [...event.fingerprint, runtimeFailure],
    }),
    tags: { ...event.tags, 'daoyuan.app': 'wiki' },
  });
}
