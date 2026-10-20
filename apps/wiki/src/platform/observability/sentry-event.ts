import type { ErrorEvent } from '@sentry/core';
import { redactSentryEventUrlQueries } from '@daoyuan/monitoring/sentry';

/** Wiki and Workshop share the Sentry project; the tag separates their events. */
export function sanitizeWikiSentryEvent(event: ErrorEvent): ErrorEvent {
  return redactSentryEventUrlQueries({ ...event, tags: { ...event.tags, 'daoyuan.app': 'wiki' } });
}
