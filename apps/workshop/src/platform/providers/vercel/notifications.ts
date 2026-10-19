import 'server-only';
import { notificationErrorCodec } from '@daoyuan/notifications/contracts';
import type { NotificationAdministrationBackend } from '@/modules/notifications/server/handlers';

const unavailable = async () => notificationErrorCodec.encode({ code: 'UNAVAILABLE' });

/** Durable notification storage belongs to the Cloudflare delivery. */
export const notificationAdministrationBackend: NotificationAdministrationBackend = {
  list: unavailable,
  get: unavailable,
  create: unavailable,
  edit: unavailable,
  remove: unavailable,
};
