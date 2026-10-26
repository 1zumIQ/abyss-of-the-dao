import 'server-only';

import type { NotificationFailureRecorder } from '@daoyuan/notifications/server';
import { logWikiServerFailure, WIKI_FAILURE_ID_HEADER } from '@daoyuan/wiki-observability/server';

/** Notification failures are Wiki server failure records under the shared failure ID header. */
export const wikiNotificationFailures: NotificationFailureRecorder = Object.freeze({
  write: logWikiServerFailure,
  failureIdHeader: WIKI_FAILURE_ID_HEADER,
});
