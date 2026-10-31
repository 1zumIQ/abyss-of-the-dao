import 'server-only';

import { DurableObject } from 'cloudflare:workers';

/**
 * The notification backend moved to its own Worker. These inert classes keep the
 * old namespaces' stored data until an explicitly authorized tombstone deploy
 * deletes them; nothing reads it, and pending Alarms simply end.
 */
class RetiredNotificationActor extends DurableObject<unknown> {
  override fetch(): Promise<Response> {
    return Promise.resolve(new Response(null, { status: 410 }));
  }

  override alarm(): Promise<void> {
    return Promise.resolve();
  }
}

export class SharedFeedActor extends RetiredNotificationActor {}
export class InboxActor extends RetiredNotificationActor {}
export class NotificationActor extends RetiredNotificationActor {}
