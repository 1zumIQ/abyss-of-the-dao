import 'server-only';

import { runFailurePhase } from '@daoyuan/monitoring/failure-phase';
import {
  NOTIFICATION_ERROR_HTTP_STATUS,
  NOTIFICATION_PAGE_SIZE,
  NOTIFICATION_SHARED_FEED_NAME,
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
import { compareNotificationReminders, createNotificationSummary, decodeNotificationRequest, NotificationDomainError } from './rules';
import {
  accountRequestCodec,
  discoveryPageCodec,
  discoveryQueryCodec,
  feedDiscoveryQueryCodec,
  hasVisibleNotificationReference,
  inboxListViewCodec,
  participatedPollsCodec,
  unreadCountCodec,
  type NotificationBindings,
} from './contracts';
import { hasNotificationOrigin, readNotificationSession } from './security';
import { logNotificationFailure, type NotificationFailureRecorder } from './diagnostics';
import { contentLengthExceedsLimit, hasIdentityContentEncoding, parseUtf8Json, readBoundedRequestBody } from '@daoyuan/http/request-body';

const privateHeaders = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' };

type NotificationApiOperation = 'unread_count' | 'list' | 'details' | 'vote' | 'read' | 'dismiss';
type NotificationTarget = Readonly<{ accountKey: string; notificationId: string }>;

const TRANSIENT_READ_ATTEMPTS = 3;
const TRANSIENT_READ_BACKOFF_MS = 100;

/** Cloudflare marks transient Actor failures `retryable`; overload needs fewer requests, not more. */
function isTransientActorFailure(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { retryable, overloaded } = error as { retryable?: unknown; overloaded?: unknown };
  return retryable === true && overloaded !== true;
}

/**
 * Repeats an idempotent Actor read after a transient platform failure, with a
 * bounded attempt count and jittered backoff. `read` looks up its own stub so
 * each attempt reaches the current instance. Mutations never use this.
 */
async function retryTransientRead<Result>(
  read: () => Promise<Result>,
  onRetry: (error: unknown) => void,
): Promise<Result> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await read();
    } catch (error) {
      if (attempt >= TRANSIENT_READ_ATTEMPTS || !isTransientActorFailure(error)) throw error;
      onRetry(error);
      const delay = TRANSIENT_READ_BACKOFF_MS * 2 ** (attempt - 1) * (0.5 + Math.random() / 2);
      await new Promise((resolve) => { setTimeout(resolve, delay); });
    }
  }
}

async function readMutationBody(request: Request): Promise<unknown> {
  if (contentLengthExceedsLimit(request.headers.get('content-length'), 16_000)
    || !hasIdentityContentEncoding(request.headers.get('content-encoding'))) {
    throw new NotificationDomainError('INVALID_REQUEST');
  }
  const bytes = await readBoundedRequestBody(request, 16_000);
  if (!bytes || bytes === 'too-large') throw new NotificationDomainError('INVALID_REQUEST');
  try { return parseUtf8Json(bytes); } catch {
    throw new NotificationDomainError('INVALID_REQUEST');
  }
}

/** The deployment's notification Actor bindings and failure recorder. */
export type NotificationConsumerDelivery = Readonly<{
  /** The Actor bindings, or null where this deployment has no notification storage. */
  readBindings(): Promise<NotificationBindings | null>;
  failures: NotificationFailureRecorder;
}>;

/** The authenticated notification consumer API over the deployment's bindings. */
export function createNotificationConsumer(delivery: NotificationConsumerDelivery) {
  function notificationFailure(code: NotificationErrorCode, failureId?: string): Response {
    return Response.json(notificationErrorCodec.encode({ code }), {
      status: NOTIFICATION_ERROR_HTTP_STATUS[code],
      headers: failureId === undefined ? privateHeaders : { ...privateHeaders, [delivery.failures.failureIdHeader]: failureId },
    });
  }

  /** Storage-reported 5xx codes are failures; other codes are expected rejections. */
  function successOrError(
    result: unknown,
    codec: Readonly<{ decode(value: unknown): unknown }>,
    operation: NotificationApiOperation,
    target: NotificationTarget,
  ): Response {
    const error = notificationErrorCodec.safeDecode(result);
    if (!error.success) return Response.json(codec.decode(result), { headers: privateHeaders });
    const { code } = error.data.data;
    const status = NOTIFICATION_ERROR_HTTP_STATUS[code];
    if (status < 500) return notificationFailure(code);
    return notificationFailure(code, logNotificationFailure(delivery.failures, { surface: 'api', operation, errorCode: code, status, ...target }));
  }

  function expectedRejection(error: unknown): Response | null {
    if (error instanceof NotificationDomainError) return notificationFailure(error.code);
    return null;
  }

  async function authenticated(
    request: Request,
    name: NotificationApiOperation,
    operation: (bindings: NotificationBindings, accountKey: string, workload: Record<string, number>) => Promise<Response>,
    notificationId?: string,
  ): Promise<Response> {
    let accountKey: string | undefined;
    const workload: Record<string, number> = {};
    try {
      const session = await runFailurePhase('wiki.notifications.session', () => readNotificationSession(request));
      if (!session) return notificationFailure('UNAUTHENTICATED');
      if (request.method !== 'GET' && !hasNotificationOrigin(request)) return notificationFailure('FORBIDDEN');
      const bindings = await delivery.readBindings();
      if (!bindings) {
        return notificationFailure('UNAVAILABLE', logNotificationFailure(delivery.failures, {
          surface: 'api', operation: name, errorCode: 'UNAVAILABLE', status: 503, notificationId,
        }));
      }
      const key = bindings.accountKey(session.subject);
      accountKey = key;
      // Domain rejections resolve inside the phase so its span stays successful.
      return await runFailurePhase(`wiki.notifications.${name}.storage`, async () => {
        try {
          return await operation(bindings, key, workload);
        } catch (error) {
          const rejection = expectedRejection(error);
          if (rejection) return rejection;
          throw error;
        }
      });
    } catch (error) {
      // Domain rejections resolved inside the storage phase; anything here is a failure.
      return notificationFailure('UNAVAILABLE', logNotificationFailure(delivery.failures, {
        surface: 'api', operation: name, errorCode: 'UNAVAILABLE', status: 503, accountKey, notificationId,
        ...(Object.keys(workload).length === 0 ? {} : { workload }),
      }, error));
    }
  }

  /** Resolves a notification that the account can see before running its operation. */
  async function visibleNotification(
    request: Request,
    name: NotificationApiOperation,
    notificationId: string,
    operation: (bindings: NotificationBindings, accountKey: string, id: string) => Promise<Response>,
  ): Promise<Response> {
    const parsed = notificationIdSchema.safeParse(notificationId);
    return authenticated(request, name, async (bindings, accountKey) => {
      // An invalid ID is rejected only after authentication.
      if (!parsed.success) throw new NotificationDomainError('INVALID_REQUEST');
      const id = parsed.data;
      const feed = bindings.SharedFeedActor.getByName(NOTIFICATION_SHARED_FEED_NAME);
      const visible = await runFailurePhase('wiki.notifications.visibility', () => (
        hasVisibleNotificationReference(feed, bindings.inbox(accountKey), id)
      ));
      if (!visible) return notificationFailure('NOT_FOUND');
      return operation(bindings, accountKey, id);
    }, parsed.success ? parsed.data : undefined);
  }

  async function getNotificationUnreadCount(request: Request): Promise<Response> {
    return authenticated(request, 'unread_count', async (bindings, accountKey, workload) => {
      const now = Date.now();
      const retried = (error: unknown) => {
        workload.transientRetries = (workload.transientRetries ?? 0) + 1;
        logNotificationFailure(delivery.failures, { surface: 'api', operation: 'unread_count', recovered: true, accountKey }, error);
      };
      const targets = await retryTransientRead(() => bindings.SharedFeedActor.getByName(NOTIFICATION_SHARED_FEED_NAME).unreadTargets(now), retried);
      // The Inbox owns validation and counting; forwarding needs no decode/re-encode.
      const count = await retryTransientRead(() => bindings.inbox(accountKey).countUnread(targets), retried);
      const unreadCount = unreadCountCodec.decode(count).data;
      return Response.json(notificationUnreadCountCodec.encode({ unreadCount }), { headers: privateHeaders });
    });
  }

  async function getNotifications(request: Request): Promise<Response> {
    return authenticated(request, 'list', async (bindings, accountKey, workload) => {
      const parsed = notificationListQuerySchema.safeParse({ page: new URL(request.url).searchParams.get('page') ?? undefined });
      if (!parsed.success) throw new NotificationDomainError('INVALID_REQUEST');
      const query = parsed.data;
      const now = Date.now();
      const offset = query.page * NOTIFICATION_PAGE_SIZE;
      workload.page = query.page;
      workload.discoveryLimit = offset + NOTIFICATION_PAGE_SIZE + 1;
      const discovery = discoveryQueryCodec.encode({ now, offset: 0, limit: offset + NOTIFICATION_PAGE_SIZE + 1 });
      const feed = bindings.SharedFeedActor.getByName(NOTIFICATION_SHARED_FEED_NAME);
      const inbox = bindings.inbox(accountKey);
      const personal = inboxListViewCodec.decode(await inbox.listView(discovery)).data;
      workload.personalCount = personal.items.length;
      workload.readCount = personal.reads.length;
      workload.dismissalCount = personal.dismissals?.length ?? 0;
      const globalRaw = await feed.discovery(feedDiscoveryQueryCodec.encode({ ...discovery.data, reads: personal.reads }));
      const readStages = new Map(personal.reads.map((read) => [read.notificationId, read.stage]));
      const dismissedIds = new Set(personal.dismissals ?? []);
      const global = discoveryPageCodec.decode(globalRaw).data.items;
      workload.globalCount = global.length;
      const metadata = [
        ...global,
        ...personal.items,
      ].sort((left, right) => compareNotificationReminders(left, right, now, readStages));
      const page = metadata.slice(offset, offset + NOTIFICATION_PAGE_SIZE).filter((notice) => !dismissedIds.has(notice.id));
      workload.summaryCount = page.length;
      workload.participationCount = page.filter((notice) => notice.pollCount > 0).length;
      workload.completedParticipationCount = 0;
      const summaries = await Promise.all(page.map(async (notice): Promise<NotificationSummary | null> => {
        const lastReadStage = readStages.get(notice.id) ?? 0;
        let participatedPolls = 0;
        if (notice.pollCount > 0) {
          try {
            const participation = await bindings.NotificationActor.getByName(notice.id).participation(accountRequestCodec.encode({ accountKey }));
            workload.completedParticipationCount += 1;
            const error = notificationErrorCodec.safeDecode(participation);
            // Deletion can commit after the index snapshot but before this RPC.
            if (error.success && error.data.data.code === 'NOT_FOUND') return null;
            participatedPolls = participatedPollsCodec.decode(participation).data;
          } catch (cause) {
            throw Object.assign(new Error('Notification participation read failed', { cause }), { notificationId: notice.id });
          }
        }
        return createNotificationSummary(notice, lastReadStage, participatedPolls, now);
      }));
      return Response.json(notificationListCodec.encode({
        items: summaries.filter((notice) => notice !== null), page: query.page, hasMore: metadata.length > offset + NOTIFICATION_PAGE_SIZE,
        dismissedIds: personal.dismissals ?? [],
      }), { headers: privateHeaders });
    });
  }

  async function getNotification(request: Request, notificationId: string): Promise<Response> {
    return visibleNotification(request, 'details', notificationId, async (bindings, accountKey, id) => (
      successOrError(await bindings.NotificationActor.getByName(id).details(accountRequestCodec.encode({ accountKey })), notificationDetailsCodec, 'details', { accountKey, notificationId: id })
    ));
  }

  async function voteNotification(request: Request, notificationId: string): Promise<Response> {
    return visibleNotification(request, 'vote', notificationId, async (bindings, accountKey, id) => {
      const command = decodeNotificationRequest(voteNotificationCommandCodec, await readMutationBody(request));
      return successOrError(await bindings.NotificationActor.getByName(id).vote(accountRequestCodec.encode({ accountKey }), command), notificationDetailsCodec, 'vote', { accountKey, notificationId: id });
    });
  }

  async function readNotification(request: Request, notificationId: string): Promise<Response> {
    return visibleNotification(request, 'read', notificationId, async (bindings, accountKey, id) => {
      const command = decodeNotificationRequest(readNotificationCommandCodec, await readMutationBody(request));
      return successOrError(await bindings.NotificationActor.getByName(id).acknowledge(accountRequestCodec.encode({ accountKey }), command), notificationDetailsCodec, 'read', { accountKey, notificationId: id });
    });
  }

  async function dismissNotification(request: Request, notificationId: string): Promise<Response> {
    return visibleNotification(request, 'dismiss', notificationId, async (bindings, accountKey, id) => {
      const { dismissed } = decodeNotificationRequest(dismissNotificationCommandCodec, await readMutationBody(request)).data;
      if (dismissed) {
        return successOrError(await bindings.NotificationActor.getByName(id).dismiss(accountRequestCodec.encode({ accountKey })), dismissNotificationResultCodec, 'dismiss', { accountKey, notificationId: id });
      }
      await bindings.inbox(accountKey).clearDismissed(id);
      return Response.json(dismissNotificationResultCodec.encode({ id, dismissed }), { headers: privateHeaders });
    });
  }

  return Object.freeze({
    getNotificationUnreadCount,
    getNotifications,
    getNotification,
    voteNotification,
    readNotification,
    dismissNotification,
  });
}
