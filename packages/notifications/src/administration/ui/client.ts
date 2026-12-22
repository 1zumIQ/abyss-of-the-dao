'use client';
import * as Effect from 'effect/Effect';

import { runPromise } from '@daoyuan/effect-kit/run';
import type { FailureOutcome } from '@daoyuan/monitoring/failure-facts';
import { readFailureIdHeader, readRayIdHeader } from '@daoyuan/monitoring/failure-reference';
import { readResponseJson, requestFailureStage, type RequestFailureReason, type RequestFailureStage } from '@daoyuan/monitoring/request-failure';
import { observeRequestLifetime } from '@daoyuan/monitoring/request-lifetime';
import {
  adminAnnouncementPageCodec,
  adminMessageListCodec,
  adminSenderListCodec,
  pauseSenderCommandCodec,
  adminNotificationCodec,
  deleteNotificationResultCodec,
  formatAdminNotificationCursor,
  notificationErrorCodec,
  notificationRecipientDirectoryCodec,
  notificationSendResultCodec,
  retractNotificationsCommandCodec,
  retractNotificationsResultCodec,
  type AdminAnnouncementPage,
  type AdminAnnouncementQuery,
  type AdminMessageFilter,
  type AdminMessageList,
  type AdminNotification,
  type AdminNotificationCursor,
  type NotificationErrorCode,
  type PauseSenderCommand,
  type RetractNotificationsCommand,
} from '@daoyuan/notifications/contracts';
import type {
  NotificationAdministrationFailureDetails,
  NotificationAdministrationFailureFacts,
  NotificationAdministrationHost,
} from './host-contract';

/**
 * A notification request failure with the shared request facts, so the
 * delivery's presenter and copyable details apply to it.
 */
export class NotificationAdministrationClientError extends Error implements NotificationAdministrationFailureFacts {
  readonly _tag = 'NotificationAdministrationClientError';
  readonly stage: RequestFailureStage;

  constructor(
    readonly code: NotificationErrorCode,
    options?: ErrorOptions,
    readonly failureId: string | null = null,
    readonly status: number | null = null,
    readonly outcomeUnknown = false,
    readonly reason: RequestFailureReason = status === null ? 'request-failed' : 'http-status',
  ) {
    super(code, options);
    this.name = 'NotificationAdministrationClientError';
    this.stage = requestFailureStage(reason);
  }
}

export type NotificationAdministrationClient = ReturnType<typeof createNotificationAdministrationClient>;

/** The administration API client over the delivery's path and failure reporting. */
export function createNotificationAdministrationClient(host: Pick<
  NotificationAdministrationHost,
  'apiPath' | 'describeFailure' | 'recordFailure'
>) {
  const base = host.apiPath;

  /** `operation` is the server record's name for the request, which its failure report carries too. */
  function exchange<Result>(
    operation: `notifications_${string}`,
    path: string,
    decode: (raw: unknown) => Result,
    method = 'GET',
    command?: unknown,
  ): Effect.Effect<Result, NotificationAdministrationClientError> {
    // A failed write after sending may have completed unless the server says otherwise.
    const mutating = method !== 'GET';
    const endpoint = path.split('?', 1)[0]!;
    /** Files the failure for the delivery, then fails with it. */
    const fail = (
      error: NotificationAdministrationClientError,
      seen: Pick<Parameters<NotificationAdministrationHost['recordFailure']>[1], 'requestId' | 'lifetime'> = {},
    ) => Effect.suspend(() => {
      const outcome: FailureOutcome = error.outcomeUnknown ? 'unknown' : 'rejected';
      host.recordFailure(error, { operation, endpoint, ...seen, ...(mutating ? { outcome } : {}) });
      return Effect.fail(error);
    });
    return Effect.gen(function* () {
      const observed = yield* Effect.promise(() => observeRequestLifetime(() => fetch(path, {
        method,
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { Accept: 'application/json', ...(command ? { 'Content-Type': 'application/json' } : {}) },
        ...(command ? { body: JSON.stringify(command) } : {}),
      })));
      if (observed.status === 'rejected') {
        return yield* fail(new NotificationAdministrationClientError(
          'UNAVAILABLE', { cause: observed.reason }, null, null, mutating,
        ), { lifetime: observed.lifetime });
      }
      const response = observed.value;
      const failureId = readFailureIdHeader(response.headers);
      const requestId = readRayIdHeader(response.headers);
      const failed = (
        code: NotificationErrorCode,
        reason: RequestFailureReason,
        outcomeUnknown: boolean,
        cause?: unknown,
      ) => fail(new NotificationAdministrationClientError(
        code, cause === undefined ? undefined : { cause }, failureId, response.status, mutating && outcomeUnknown, reason,
      ), { requestId });
      const unknownAfterResponse = response.ok || response.status >= 500;
      const raw = yield* readResponseJson(response).pipe(Effect.catch(({ reason, cause }) => (
        // An error status stays the answer; the unreadable body is only its cause.
        failed('UNAVAILABLE', response.ok ? reason : 'http-status', unknownAfterResponse, cause)
      )));
      const error = notificationErrorCodec.currentSchema.safeParse(raw);
      if (error.success) return yield* failed(error.data.data.code, 'http-status', response.status >= 500);
      if (!response.ok) return yield* failed('UNAVAILABLE', 'http-status', unknownAfterResponse, error.error);
      return yield* Effect.try({ try: () => decode(raw), catch: (cause) => cause }).pipe(
        Effect.catch((cause) => failed('UNAVAILABLE', 'response-incompatible', true, cause)),
      );
    });
  }

  function request<Result>(
    operation: `notifications_${string}`,
    path: string,
    decode: (raw: unknown) => Result,
    method?: string,
    command?: unknown,
  ): Promise<Result> {
    return runPromise(exchange(operation, path, decode, method, command));
  }

  /** A list URL that names only the parameters away from their defaults. */
  function listPath(path: string, parameters: Readonly<Record<string, string | null>>, cursor: AdminNotificationCursor | null): string {
    const search = new URLSearchParams();
    for (const [name, value] of Object.entries(parameters)) if (value !== null) search.set(name, value);
    if (cursor) search.set('cursor', formatAdminNotificationCursor(cursor));
    const query = search.toString();
    return query === '' ? path : `${path}?${query}`;
  }

  function loadAnnouncements(query: AdminAnnouncementQuery): Promise<AdminAnnouncementPage> {
    const path = listPath(base, { q: query.search === '' ? null : query.search, polls: query.polls === 'all' ? null : query.polls }, query.cursor);
    return request('notifications_announcements', path, (raw) => adminAnnouncementPageCodec.decode(raw).data);
  }
  function loadMessages(query: AdminMessageFilter & Readonly<{ cursor: AdminNotificationCursor | null }>): Promise<AdminMessageList> {
    const path = listPath(`${base}/messages`, {
      q: query.search === '' ? null : query.search,
      sender: query.sender,
      sent: query.sent === 'all' ? null : query.sent,
      read: query.read === 'any' ? null : query.read,
    }, query.cursor);
    return request('notifications_messages', path, (raw) => adminMessageListCodec.decode(raw).data);
  }
  function retractNotifications(command: RetractNotificationsCommand) {
    return request('notifications_retract', `${base}/retractions`, (raw) => retractNotificationsResultCodec.decode(raw).data, 'POST', retractNotificationsCommandCodec.encode(command));
  }
  function loadNotification(id: string): Promise<AdminNotification> {
    return request('notifications_get', `${base}/${encodeURIComponent(id)}`, (raw) => adminNotificationCodec.decode(raw).data);
  }
  function loadSenders() {
    return request('notifications_senders', `${base}/senders`, (raw) => adminSenderListCodec.decode(raw).data);
  }
  /** Pausing stops the sender's new sends; the answer is the updated list. */
  function pauseSender(command: PauseSenderCommand) {
    return request('notifications_pause_sender', `${base}/senders`, (raw) => adminSenderListCodec.decode(raw).data, 'PUT', pauseSenderCommandCodec.encode(command));
  }
  /** One send from the form; a retry with the same batch ID returns its first result. */
  function sendNotification(command: unknown) {
    return request('notifications_send', `${base}/sends`, (raw) => notificationSendResultCodec.decode(raw).data, 'POST', command);
  }
  /** People matching a name or @username, each role's size, and who the form sends as. */
  function loadRecipients(search: string) {
    const path = search === '' ? `${base}/people` : `${base}/people?${new URLSearchParams({ q: search })}`;
    return request('notifications_recipients', path, (raw) => notificationRecipientDirectoryCodec.decode(raw).data);
  }
  function editNotification(id: string, command: unknown): Promise<AdminNotification> {
    return request('notifications_edit', `${base}/${encodeURIComponent(id)}`, (raw) => adminNotificationCodec.decode(raw).data, 'PUT', command);
  }

  function deleteNotification(id: string, command: unknown): Promise<void> {
    return runPromise(Effect.asVoid(exchange(
      'notifications_remove',
      `${base}/${encodeURIComponent(id)}`,
      (raw) => deleteNotificationResultCodec.decode(raw).data,
      'DELETE',
      command,
    )));
  }

  /** Copyable facts of a failed notification request, as the delivery filed it. */
  function failureDetails(error: unknown): NotificationAdministrationFailureDetails | null {
    return error instanceof NotificationAdministrationClientError ? host.describeFailure(error) : null;
  }

  return Object.freeze({
    loadAnnouncements,
    loadMessages,
    retractNotifications,
    loadNotification,
    sendNotification,
    loadSenders,
    pauseSender,
    loadRecipients,
    editNotification,
    deleteNotification,
    failureDetails,
  });
}
