import { getNotificationUnreadCount } from '@/modules/notifications/server/consumer';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const GET = getNotificationUnreadCount;
