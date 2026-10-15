import 'server-only';

import { z } from 'zod';
import { getNotificationBindings } from '#wiki/provider/notifications';
import {
  NOTIFICATION_PAGE_SIZE,
  dismissNotificationCommandCodec,
  dismissNotificationResultCodec,
  notificationDetailsCodec,
  notificationErrorCodec,
  notificationIdSchema,
  notificationListCodec,
  notificationListQuerySchema,
  notificationUnreadCountCodec,
  readNotificationCommandCodec,
  voteNotificationCommandCodec,
  type NotificationErrorCode,
  type NotificationSummary,
} from '@daoyuan/notifications/contracts';
import { compareNotificationReminders, createNotificationSummary } from './rules';
import {
  accountRequestCodec,
  discoveryPageCodec,
  discoveryQueryCodec,
  feedDiscoveryQueryCodec,
  inboxListViewCodec,
  inboxReadStateCodec,
  referenceExistsCodec,
  referenceLookupCodec,
  participatedPollsCodec,
  unreadCountCodec,
  unreadCountQueryCodec,
  type NotificationBindings,
} from '@/modules/notifications/server/contracts';
import { hasNotificationOrigin, readNotificationSession } from '@/modules/notifications/server/security';
import { contentLengthExceedsLimit, hasIdentityContentEncoding, parseUtf8Json, readBoundedRequestBody } from '@/platform/http';

const privateHeaders = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' };

function notificationFailure(code: NotificationErrorCode): Response {
  const statuses: Record<NotificationErrorCode, number> = {
    INVALID_REQUEST: 400, UNAUTHENTICATED: 401, FORBIDDEN: 403, NOT_FOUND: 404,
    CONTENT_REVISION_CONFLICT: 409, CREATE_INTENT_CONFLICT: 409, POLL_CLOSED: 409, POLL_OPEN: 409,
    INVALID_SELECTION: 400, INVALID_POLL_STRUCTURE: 400, DEADLINE_CHANGE_NOT_ALLOWED: 400,
    INVALID_READ_STAGE: 400, DISCOVERY_UPDATE_FAILED: 503, UNAVAILABLE: 503,
  };
  return Response.json(notificationErrorCodec.encode({ code }), { status: statuses[code], headers: privateHeaders });
}

async function visibleReference(bindings: NotificationBindings, accountKey: string, id: string): Promise<boolean> {
  const lookup = referenceLookupCodec.encode({ id });
  const [global, personal] = await Promise.all([
    bindings.SharedFeedActor.getByName('site').contains(lookup), bindings.inbox(accountKey).contains(lookup),
  ]);
  return referenceExistsCodec.decode(global).data || referenceExistsCodec.decode(personal).data;
}

function successOrError(result: unknown): Response {
  const error = notificationErrorCodec.safeDecode(result);
  if (error.success) return notificationFailure(error.data.data.code);
  return Response.json(notificationDetailsCodec.decode(result), { headers: privateHeaders });
}

async function authenticated(
  request: Request,
  operation: (bindings: NotificationBindings, accountKey: string) => Promise<Response>,
): Promise<Response> {
  try {
    const session = await readNotificationSession(request);
    if (!session) return notificationFailure('UNAUTHENTICATED');
    if (request.method !== 'GET' && !hasNotificationOrigin(request)) return notificationFailure('FORBIDDEN');
    const bindings = await getNotificationBindings();
    if (!bindings) return notificationFailure('UNAVAILABLE');
    return await operation(bindings, bindings.accountKey(session.subject));
  } catch (error) {
    return notificationFailure(error instanceof z.ZodError ? 'INVALID_REQUEST' : 'UNAVAILABLE');
  }
}

async function aggregateUnreadCount(bindings: NotificationBindings, accountKey: string, query: unknown): Promise<number> {
  const [globalCount, personalCount] = await Promise.all([
    bindings.SharedFeedActor.getByName('site').unreadCount(query),
    bindings.inbox(accountKey).unreadCount(query),
  ]);
  return unreadCountCodec.decode(globalCount).data + unreadCountCodec.decode(personalCount).data;
}

export async function getNotificationUnreadCount(request: Request): Promise<Response> {
  return authenticated(request, async (bindings, accountKey) => {
    const now = Date.now();
    const { reads, dismissals } = inboxReadStateCodec.decode(await bindings.inbox(accountKey).readState()).data;
    const unreadCount = await aggregateUnreadCount(bindings, accountKey, unreadCountQueryCodec.encode({ now, reads, dismissedIds: dismissals ?? [] }));
    return Response.json(notificationUnreadCountCodec.encode({ unreadCount }), { headers: privateHeaders });
  });
}

export async function getNotifications(request: Request): Promise<Response> {
  return authenticated(request, async (bindings, accountKey) => {
    const query = notificationListQuerySchema.parse({ page: new URL(request.url).searchParams.get('page') ?? undefined });
    const now = Date.now();
    const offset = query.page * NOTIFICATION_PAGE_SIZE;
    const discovery = discoveryQueryCodec.encode({ now, offset: 0, limit: offset + NOTIFICATION_PAGE_SIZE + 1 });
    const feed = bindings.SharedFeedActor.getByName('site');
    const inbox = bindings.inbox(accountKey);
    const personal = inboxListViewCodec.decode(await inbox.listView(discovery)).data;
    const globalRaw = await feed.discovery(feedDiscoveryQueryCodec.encode({ ...discovery.data, reads: personal.reads }));
    const readStages = new Map(personal.reads.map((read) => [read.notificationId, read.stage]));
    const dismissedIds = new Set(personal.dismissals ?? []);
    const metadata = [
      ...discoveryPageCodec.decode(globalRaw).data.items,
      ...personal.items,
    ].sort((left, right) => compareNotificationReminders(left, right, now, readStages));
    const page = metadata.slice(offset, offset + NOTIFICATION_PAGE_SIZE).filter((notice) => !dismissedIds.has(notice.id));
    const summaries = await Promise.all(page.map(async (notice): Promise<NotificationSummary | null> => {
      const lastReadStage = readStages.get(notice.id) ?? 0;
      let participatedPolls = 0;
      if (notice.pollCount > 0) {
        const participation = await bindings.NotificationActor.getByName(notice.id).participation(accountRequestCodec.encode({ accountKey }));
        const error = notificationErrorCodec.safeDecode(participation);
        // Deletion can commit after the index snapshot but before this RPC.
        if (error.success && error.data.data.code === 'NOT_FOUND') return null;
        participatedPolls = participatedPollsCodec.decode(participation).data;
      }
      return createNotificationSummary(notice, lastReadStage, participatedPolls, now);
    }));
    return Response.json(notificationListCodec.encode({
      items: summaries.filter((notice) => notice !== null), page: query.page, hasMore: metadata.length > offset + NOTIFICATION_PAGE_SIZE,
      dismissedIds: personal.dismissals ?? [],
    }), { headers: privateHeaders });
  });
}

export async function getNotification(request: Request, notificationId: string): Promise<Response> {
  return authenticated(request, async (bindings, accountKey) => {
    const id = notificationIdSchema.parse(notificationId);
    if (!await visibleReference(bindings, accountKey, id)) return notificationFailure('NOT_FOUND');
    return successOrError(await bindings.NotificationActor.getByName(id).details(accountRequestCodec.encode({ accountKey })));
  });
}

async function readMutationBody(request: Request): Promise<unknown> {
  if (contentLengthExceedsLimit(request.headers.get('content-length'), 16_000)
    || !hasIdentityContentEncoding(request.headers.get('content-encoding'))) {
    throw new z.ZodError([{ code: 'custom', path: [], message: 'Unsupported request body' }]);
  }
  const bytes = await readBoundedRequestBody(request, 16_000);
  if (!bytes || bytes === 'too-large') throw new z.ZodError([{ code: 'custom', path: [], message: 'Unsupported request body' }]);
  try { return parseUtf8Json(bytes); } catch {
    throw new z.ZodError([{ code: 'custom', path: [], message: 'Invalid JSON' }]);
  }
}

export async function voteNotification(request: Request, notificationId: string): Promise<Response> {
  return authenticated(request, async (bindings, accountKey) => {
    const id = notificationIdSchema.parse(notificationId);
    if (!await visibleReference(bindings, accountKey, id)) return notificationFailure('NOT_FOUND');
    const command = voteNotificationCommandCodec.decode(await readMutationBody(request));
    return successOrError(await bindings.NotificationActor.getByName(id).vote(accountRequestCodec.encode({ accountKey }), command));
  });
}

export async function readNotification(request: Request, notificationId: string): Promise<Response> {
  return authenticated(request, async (bindings, accountKey) => {
    const id = notificationIdSchema.parse(notificationId);
    if (!await visibleReference(bindings, accountKey, id)) return notificationFailure('NOT_FOUND');
    const command = readNotificationCommandCodec.decode(await readMutationBody(request));
    return successOrError(await bindings.NotificationActor.getByName(id).acknowledge(accountRequestCodec.encode({ accountKey }), command));
  });
}

export async function dismissNotification(request: Request, notificationId: string): Promise<Response> {
  return authenticated(request, async (bindings, accountKey) => {
    const id = notificationIdSchema.parse(notificationId);
    if (!await visibleReference(bindings, accountKey, id)) return notificationFailure('NOT_FOUND');
    const { dismissed } = dismissNotificationCommandCodec.decode(await readMutationBody(request)).data;
    if (dismissed) {
      const result = await bindings.NotificationActor.getByName(id).dismiss(accountRequestCodec.encode({ accountKey }));
      const error = notificationErrorCodec.safeDecode(result);
      if (error.success) return notificationFailure(error.data.data.code);
      return Response.json(dismissNotificationResultCodec.decode(result), { headers: privateHeaders });
    }
    await bindings.inbox(accountKey).setDismissed(id, false);
    return Response.json(dismissNotificationResultCodec.encode({ id, dismissed }), { headers: privateHeaders });
  });
}
