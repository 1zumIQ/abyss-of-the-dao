import 'server-only';

import { notificationIdSchema } from '@daoyuan/notifications/contracts';
import { referenceExistsCodec, referenceLookupCodec } from '@/modules/notifications/server/contracts';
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
    if (global) return await environment.SharedFeedActor.getByName('site').fetch(request);
    if (account) return await environment.InboxActor.getByName(`discord:${session.subject}`).fetch(request);
    const id = notificationIdSchema.safeParse(detailMatch?.[1]);
    if (!id.success) return new Response(null, { status: 404 });
    const lookup = referenceLookupCodec.encode({ id: id.data });
    const [globalReference, personalReference] = await Promise.all([
      environment.SharedFeedActor.getByName('site').contains(lookup),
      environment.InboxActor.getByName(`discord:${session.subject}`).contains(lookup),
    ]);
    if (!referenceExistsCodec.decode(globalReference).data && !referenceExistsCodec.decode(personalReference).data) {
      return new Response(null, { status: 403 });
    }
    return await environment.NotificationActor.getByName(id.data).fetch(request);
  } catch {
    return new Response(null, { status: 503, headers: { 'Cache-Control': 'private, no-store' } });
  }
}
