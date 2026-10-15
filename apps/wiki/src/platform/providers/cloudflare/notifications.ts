import 'server-only';

import { notificationInboxName, type NotificationBindings } from '@/modules/notifications/server/contracts';

export async function getNotificationBindings(): Promise<NotificationBindings | null> {
  const { env } = await import('cloudflare:workers');
  return {
    SharedFeedActor: env.SharedFeedActor,
    NotificationActor: env.NotificationActor,
    accountKey(subject) { return env.InboxActor.idFromName(notificationInboxName(subject)).toString(); },
    inbox(accountKey) { return env.InboxActor.get(env.InboxActor.idFromString(accountKey)); },
  };
}
