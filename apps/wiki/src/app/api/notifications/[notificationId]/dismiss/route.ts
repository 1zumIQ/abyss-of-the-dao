import { wikiNotificationConsumer } from '@/platform/notifications/consumer';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request, context: { params: Promise<{ notificationId: string }> }) {
  return wikiNotificationConsumer.dismissNotification(request, (await context.params).notificationId);
}
