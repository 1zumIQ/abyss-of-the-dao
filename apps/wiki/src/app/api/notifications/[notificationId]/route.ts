import { wikiNotificationConsumer } from '@/platform/notifications/consumer';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request, context: { params: Promise<{ notificationId: string }> }) {
  return wikiNotificationConsumer.getNotification(request, (await context.params).notificationId);
}
