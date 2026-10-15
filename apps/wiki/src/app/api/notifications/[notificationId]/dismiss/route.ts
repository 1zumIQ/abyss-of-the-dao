import { dismissNotification } from '@/modules/notifications/server/consumer';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request, context: { params: Promise<{ notificationId: string }> }) {
  return dismissNotification(request, (await context.params).notificationId);
}
