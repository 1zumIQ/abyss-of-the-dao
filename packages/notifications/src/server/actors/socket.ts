import 'server-only';

import { NOTIFICATION_SHARED_FEED_NAME, notificationIdSchema } from '@daoyuan/notifications/contracts';
import { hasVisibleNotificationReference, notificationInboxName } from '../contracts';
import { logNotificationFailure, type NotificationFailureRecorder } from '../diagnostics';
import { hasNotificationOrigin, readNotificationSession } from '../security';
import { runFailurePhase } from '@daoyuan/monitoring/failure-phase';

import type { NotificationActorEnvironment } from './environment';

/** Runs in the native Worker; vinext and cross-zone HTTP do not relay 101. */
export async function handleNotificationSocket(
  request: Request,
  environment: NotificationActorEnvironment,
  failures: NotificationFailureRecorder,
): Promise<Response | null> {
  const url = new URL(request.url);
  const global = url.pathname === '/api/notifications/socket/global';
  const account = url.pathname === '/api/notifications/socket/account';
  const detailMatch = /^\/api\/notifications\/socket\/detail\/([^/]+)$/u.exec(url.pathname);
  if (!global && !account && !detailMatch) return null;
  if (request.method !== 'GET' || request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
    return new Response(null, { status: 426, headers: { 'Cache-Control': 'private, no-store' } });
  }
  if (!hasNotificationOrigin(request) || url.search) return new Response(null, { status: 403 });
  const operation = global ? 'socket_global' : account ? 'socket_account' : 'socket_detail';
  let accountKey: string | undefined;
  let notificationId: string | undefined;
  try {
    const session = await runFailurePhase('wiki.notifications.session', () => readNotificationSession(request));
    if (!session) return new Response(null, { status: 401 });
    const feed = environment.SharedFeedActor.getByName(NOTIFICATION_SHARED_FEED_NAME);
    const inboxId = environment.InboxActor.idFromName(notificationInboxName(session.subject));
    accountKey = inboxId.toString();
    const inbox = environment.InboxActor.get(inboxId);
    // The upgrade is one RPC to the owning Actor; the platform traces it natively.
    if (global) return await runFailurePhase('wiki.notifications.socket_upgrade', () => feed.fetch(request));
    if (account) return await runFailurePhase('wiki.notifications.socket_upgrade', () => inbox.fetch(request));
    const id = notificationIdSchema.safeParse(detailMatch?.[1]);
    if (!id.success) return new Response(null, { status: 404 });
    notificationId = id.data;
    const visible = await runFailurePhase('wiki.notifications.visibility', () => (
      hasVisibleNotificationReference(feed, inbox, id.data)
    ));
    if (!visible) return new Response(null, { status: 403 });
    return await runFailurePhase('wiki.notifications.socket_upgrade', () => (
      environment.NotificationActor.getByName(id.data).fetch(request)
    ));
  } catch (error) {
    const failureId = logNotificationFailure(failures, { surface: 'socket', operation, status: 503, accountKey, notificationId }, error);
    const headers = new Headers({ 'Cache-Control': 'private, no-store' });
    if (failureId !== undefined) headers.set(failures.failureIdHeader, failureId);
    return new Response(null, { status: 503, headers });
  }
}
