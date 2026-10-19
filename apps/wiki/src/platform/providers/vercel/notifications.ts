import 'server-only';

import type { NotificationBindings } from '@/modules/notifications/server/contracts';

export async function getNotificationBindings(): Promise<NotificationBindings | null> {
  return null;
}
