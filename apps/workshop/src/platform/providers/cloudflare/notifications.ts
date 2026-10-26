import 'server-only';
import { env } from 'cloudflare:workers';
import type { NotificationAdministrationBackend } from '@daoyuan/notifications/administration/server';
import { NOTIFICATION_SHARED_FEED_NAME, type AdminNotificationActorRpc, type AdminNotificationFeedRpc } from '@daoyuan/notifications/contracts';

function notification(id: string) {
  if (!env.NotificationActor) throw new Error('Notification storage is unavailable');
  const stub = env.NotificationActor.getByName(id);
  // Preserve the native stub identity and narrow only the shared RPC methods;
  // external Wrangler bindings deliberately have no Wiki app-source type.
  return stub as typeof stub & AdminNotificationActorRpc;
}

function feed() {
  if (!env.SharedFeedActor) throw new Error('Notification storage is unavailable');
  const stub = env.SharedFeedActor.getByName(NOTIFICATION_SHARED_FEED_NAME);
  return stub as typeof stub & AdminNotificationFeedRpc;
}

export const notificationAdministrationBackend: NotificationAdministrationBackend = {
  list: (page) => feed().adminList(page),
  get: (id) => notification(id).adminGet(),
  create: (id, command) => notification(id).create(command),
  edit: (id, command) => notification(id).edit(command),
  remove: (id, command) => notification(id).remove(command),
};
