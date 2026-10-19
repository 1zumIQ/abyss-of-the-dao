import { voteNotification } from '@/modules/notifications/server/consumer';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request, context: { params: Promise<{ notificationId: string }> }) {
  return voteNotification(request, (await context.params).notificationId);
}
