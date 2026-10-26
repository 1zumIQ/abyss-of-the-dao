import 'server-only';

import { NotificationActor as NotificationOwnerActor } from '@daoyuan/notifications/server/actors';

import { wikiNotificationFailures } from '@/platform/notifications/failures';

export { InboxActor, SharedFeedActor } from '@daoyuan/notifications/server/actors';

/** The registered notification owner Actor reports through Wiki server failure records. */
export class NotificationActor extends NotificationOwnerActor<CloudflareEnv> {
  protected override readonly failures = wikiNotificationFailures;
}
