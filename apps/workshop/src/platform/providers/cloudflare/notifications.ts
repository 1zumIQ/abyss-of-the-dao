import 'server-only';
import { env } from 'cloudflare:workers';
import type { NotificationAdministrationBackend } from '@daoyuan/notifications/administration/server';

function administration(): NotificationAdministrationBackend {
  if (!env.NOTIFICATION_ADMINISTRATION) throw new Error('Notification storage is unavailable');
  // The notification Worker deploys independently, so its entrypoint has no app-source type.
  return env.NOTIFICATION_ADMINISTRATION as unknown as NotificationAdministrationBackend;
}

export const notificationAdministrationBackend: NotificationAdministrationBackend = {
  announcements: (query) => administration().announcements(query),
  messages: (query) => administration().messages(query),
  get: (id) => administration().get(id),
  send: (request) => administration().send(request),
  retract: (request) => administration().retract(request),
  senders: () => administration().senders(),
  pauseSender: (command) => administration().pauseSender(command),
  edit: (id, command) => administration().edit(id, command),
  remove: (id, command) => administration().remove(id, command),
};
