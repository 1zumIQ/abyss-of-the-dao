'use client';
import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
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
  NotificationAdministrationFailureStage,
  NotificationAdministrationHost,
} from './host-contract';

/**
 * A notification request failure with the shared request facts, so the
 * delivery's presenter and copyable details apply to it.
 */
export class NotificationAdministrationClientError extends Error implements NotificationAdministrationFailureFacts {
  constructor(
    readonly code: NotificationErrorCode,
    options?: ErrorOptions,
    readonly failureId: string | null = null,
    readonly status: number | null = null,
    readonly outcomeUnknown = false,
    readonly stage: NotificationAdministrationFailureStage = status === null ? 'transport' : 'rejected',
  ) {
    super(code, options);
    this.name = 'NotificationAdministrationClientError';
  }
}

export type NotificationOperation =
  | 'list_announcements'
  | 'list_messages'
  | 'retract_notifications'
  | 'list_senders'
  | 'pause_sender'
  | 'read_notification'
  | 'publish_notification'
  | 'edit_notification'
  | 'delete_notification';

export type NotificationAdministrationClient = ReturnType<typeof createNotificationAdministrationClient>;

/** The administration API client over the delivery's path, failure IDs and reporting. */
export function createNotificationAdministrationClient(host: Pick<
  NotificationAdministrationHost,
  'apiPath' | 'describeFailure' | 'readFailureId' | 'reportFailure'
>) {
  const base = host.apiPath;

  function exchange<Result>(
    path: string,
    decode: (raw: unknown) => Result,
    method = 'GET',
    command?: unknown,
  ): Effect.Effect<Result, NotificationAdministrationClientError> {
    // A failed write after sending may have completed unless the server says otherwise.
    const mutating = method !== 'GET';
    const exchanged = Effect.gen(function* () {
      const response = yield* portStep(() => fetch(path, {
        method,
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { Accept: 'application/json', ...(command ? { 'Content-Type': 'application/json' } : {}) },
        ...(command ? { body: JSON.stringify(command) } : {}),
      })).pipe(Effect.mapError((cause) => (
        new NotificationAdministrationClientError('UNAVAILABLE', { cause }, null, null, mutating, 'transport')
      )));
      const failureId = host.readFailureId(response.headers);
      const unknownAfterResponse = mutating && (response.ok || response.status >= 500);
      const raw = yield* portStep((): Promise<unknown> => response.json()).pipe(Effect.mapError((cause) => (
        new NotificationAdministrationClientError('UNAVAILABLE', { cause }, failureId, response.status, unknownAfterResponse, 'response')
      )));
      const error = notificationErrorCodec.currentSchema.safeParse(raw);
      if (error.success) {
        return yield* Effect.fail(new NotificationAdministrationClientError(
          error.data.data.code, undefined, failureId, response.status, mutating && response.status >= 500,
        ));
      }
      if (!response.ok) {
        return yield* Effect.fail(
          new NotificationAdministrationClientError('UNAVAILABLE', { cause: error.error }, failureId, response.status, unknownAfterResponse),
        );
      }
      return yield* Effect.try({
        try: () => decode(raw),
        catch: (cause) => new NotificationAdministrationClientError('UNAVAILABLE', { cause }, failureId, response.status, mutating, 'result'),
      });
    });
    return exchanged.pipe(Effect.tapError((error) => Effect.sync(() => {
      if (error.code === 'UNAVAILABLE') host.reportFailure(error, error.failureId === null ? {} : { failureId: error.failureId });
    })));
  }

  function request<Result>(
    path: string,
    decode: (raw: unknown) => Result,
    method?: string,
    command?: unknown,
  ): Promise<Result> {
    return runPromise(exchange(path, decode, method, command));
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
    return request(path, (raw) => adminAnnouncementPageCodec.decode(raw).data);
  }
  function loadMessages(query: AdminMessageFilter & Readonly<{ cursor: AdminNotificationCursor | null }>): Promise<AdminMessageList> {
    const path = listPath(`${base}/messages`, {
      q: query.search === '' ? null : query.search,
      sender: query.sender,
      sent: query.sent === 'all' ? null : query.sent,
      read: query.read === 'any' ? null : query.read,
    }, query.cursor);
    return request(path, (raw) => adminMessageListCodec.decode(raw).data);
  }
  function retractNotifications(command: RetractNotificationsCommand) {
    return request(`${base}/retractions`, (raw) => retractNotificationsResultCodec.decode(raw).data, 'POST', retractNotificationsCommandCodec.encode(command));
  }
  function loadNotification(id: string): Promise<AdminNotification> {
    return request(`${base}/${encodeURIComponent(id)}`, (raw) => adminNotificationCodec.decode(raw).data);
  }
  function loadSenders() {
    return request(`${base}/senders`, (raw) => adminSenderListCodec.decode(raw).data);
  }
  /** Pausing stops the sender's new sends; the answer is the updated list. */
  function pauseSender(command: PauseSenderCommand) {
    return request(`${base}/senders`, (raw) => adminSenderListCodec.decode(raw).data, 'PUT', pauseSenderCommandCodec.encode(command));
  }
  /** One send from the form; a retry with the same batch ID returns its first result. */
  function sendNotification(command: unknown) {
    return request(`${base}/sends`, (raw) => notificationSendResultCodec.decode(raw).data, 'POST', command);
  }
  /** People matching a name or @username, each role's size, and who the form sends as. */
  function loadRecipients(search: string) {
    const path = search === '' ? `${base}/people` : `${base}/people?${new URLSearchParams({ q: search })}`;
    return request(path, (raw) => notificationRecipientDirectoryCodec.decode(raw).data);
  }
  function editNotification(id: string, command: unknown): Promise<AdminNotification> {
    return request(`${base}/${encodeURIComponent(id)}`, (raw) => adminNotificationCodec.decode(raw).data, 'PUT', command);
  }

  function deleteNotification(id: string, command: unknown): Promise<void> {
    return runPromise(Effect.asVoid(exchange(
      `${base}/${encodeURIComponent(id)}`,
      (raw) => deleteNotificationResultCodec.decode(raw).data,
      'DELETE',
      command,
    )));
  }

  /** Copyable facts of a failed notification request; reads have no state outcome. */
  function failureDetails(error: unknown, operation: NotificationOperation): NotificationAdministrationFailureDetails | null {
    if (!(error instanceof NotificationAdministrationClientError)) return null;
    const details = host.describeFailure(error, operation);
    return operation.startsWith('list_') || operation === 'read_notification' ? { ...details, outcome: null } : details;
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
