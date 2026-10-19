import 'server-only';

import { NOTIFICATION_SHARED_FEED_NAME, notificationIdSchema } from '@daoyuan/notifications/contracts';
import { hasVisibleNotificationReference, notificationInboxName } from '@/modules/notifications/server/contracts';
import { hasNotificationOrigin, readNotificationSession } from '@/modules/notifications/server/security';

/** Runs in the native Worker; vinext and cross-zone HTTP do not relay 101. */
export async function handleNotificationSocket(request: Request, environment: CloudflareEnv): Promise<Response | null> {
  const url = new URL(request.url);
  const global = url.pathname === '/api/notifications/socket/global';
  const account = url.pathname === '/api/notifications/socket/account';
  const detailMatch = /^\/api\/notifications\/socket\/detail\/([^/]+)$/u.exec(url.pathname);
  if (!global && !account && !detailMatch) return null;
  if (request.method !== 'GET' || request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
    return new Response(null, { status: 426, headers: { 'Cache-Control': 'private, no-store' } });
  }
  if (!hasNotificationOrigin(request) || url.search) return new Response(null, { status: 403 });
  try {
    const session = await readNotificationSession(request);
    if (!session) return new Response(null, { status: 401 });
    const feed = environment.SharedFeedActor.getByName(NOTIFICATION_SHARED_FEED_NAME);
    const inbox = environment.InboxActor.getByName(notificationInboxName(session.subject));
    if (global) return await feed.fetch(request);
    if (account) return await inbox.fetch(request);
    const id = notificationIdSchema.safeParse(detailMatch?.[1]);
    if (!id.success) return new Response(null, { status: 404 });
    if (!await hasVisibleNotificationReference(feed, inbox, id.data)) return new Response(null, { status: 403 });
    return await environment.NotificationActor.getByName(id.data).fetch(request);
  } catch {
    return new Response(null, { status: 503, headers: { 'Cache-Control': 'private, no-store' } });
  }
}
