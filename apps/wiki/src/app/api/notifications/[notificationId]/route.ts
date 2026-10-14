import { getNotification } from '@/modules/notifications/server/consumer';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request, context: { params: Promise<{ notificationId: string }> }) {
  return getNotification(request, (await context.params).notificationId);
}
