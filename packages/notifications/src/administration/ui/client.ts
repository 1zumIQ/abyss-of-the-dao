'use client';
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

  async function request<Result>(
    path: string,
    decode: (raw: unknown) => Result,
    method = 'GET',
    command?: unknown,
  ): Promise<Result> {
    // A failed write after sending may have completed unless the server says otherwise.
    const mutating = method !== 'GET';
    try {
      let response: Response;
      try {
        response = await fetch(path, {
          method,
          cache: 'no-store',
          credentials: 'same-origin',
          headers: { Accept: 'application/json', ...(command ? { 'Content-Type': 'application/json' } : {}) },
          ...(command ? { body: JSON.stringify(command) } : {}),
        });
      } catch (cause) { throw new NotificationAdministrationClientError('UNAVAILABLE', { cause }, null, null, mutating, 'transport'); }
      const failureId = host.readFailureId(response.headers);
      const unknownAfterResponse = mutating && (response.ok || response.status >= 500);
      let raw: unknown;
      try { raw = await response.json() as unknown; }
      catch (cause) {
        throw new NotificationAdministrationClientError('UNAVAILABLE', { cause }, failureId, response.status, unknownAfterResponse, 'response');
      }
      const error = notificationErrorCodec.currentSchema.safeParse(raw);
      if (error.success) {
        throw new NotificationAdministrationClientError(
          error.data.data.code, undefined, failureId, response.status, mutating && response.status >= 500,
        );
      }
      if (!response.ok) {
        throw new NotificationAdministrationClientError('UNAVAILABLE', { cause: error.error }, failureId, response.status, unknownAfterResponse);
      }
      try { return decode(raw); }
      catch (cause) { throw new NotificationAdministrationClientError('UNAVAILABLE', { cause }, failureId, response.status, mutating, 'result'); }
    } catch (error) {
      if (error instanceof NotificationAdministrationClientError && error.code === 'UNAVAILABLE') {
        host.reportFailure(error, error.failureId === null ? {} : { failureId: error.failureId });
      }
      throw error;
    }
  }

  /** A list URL that names only the parameters away from their defaults. */
  function listPath(path: string, parameters: Readonly<Record<string, string | null>>, cursor: AdminNotificationCursor | null): string {
    const search = new URLSearchParams();
    for (const [name, value] of Object.entries(parameters)) if (value !== null) search.set(name, value);
    if (cursor) search.set('cursor', formatAdminNotificationCursor(cursor));
    const query = search.toString();
    return query === '' ? path : `${path}?${query}`;
  }

  async function loadAnnouncements(query: AdminAnnouncementQuery): Promise<AdminAnnouncementPage> {
    const path = listPath(base, { q: query.search === '' ? null : query.search, polls: query.polls === 'all' ? null : query.polls }, query.cursor);
    return request(path, (raw) => adminAnnouncementPageCodec.decode(raw).data);
  }
  async function loadMessages(query: AdminMessageFilter & Readonly<{ cursor: AdminNotificationCursor | null }>): Promise<AdminMessageList> {
    const path = listPath(`${base}/messages`, {
      q: query.search === '' ? null : query.search,
      sender: query.sender,
      sent: query.sent === 'all' ? null : query.sent,
      read: query.read === 'any' ? null : query.read,
    }, query.cursor);
    return request(path, (raw) => adminMessageListCodec.decode(raw).data);
  }
  async function retractNotifications(command: RetractNotificationsCommand) {
    return request(`${base}/retractions`, (raw) => retractNotificationsResultCodec.decode(raw).data, 'POST', retractNotificationsCommandCodec.encode(command));
  }
  async function loadNotification(id: string): Promise<AdminNotification> {
    return request(`${base}/${encodeURIComponent(id)}`, (raw) => adminNotificationCodec.decode(raw).data);
  }
  async function loadSenders() {
    return request(`${base}/senders`, (raw) => adminSenderListCodec.decode(raw).data);
  }
  /** Pausing stops the sender's new sends; the answer is the updated list. */
  async function pauseSender(command: Readonly<{ key: string; paused: boolean }>) {
    return request(`${base}/senders`, (raw) => adminSenderListCodec.decode(raw).data, 'PUT', pauseSenderCommandCodec.encode(command));
  }
  /** One send from the form; a retry with the same batch ID returns its first result. */
  async function sendNotification(command: unknown) {
    return request(`${base}/sends`, (raw) => notificationSendResultCodec.decode(raw).data, 'POST', command);
  }
  /** People matching a name or @username, each role's size, and who the form sends as. */
  async function loadRecipients(search: string) {
    const path = search === '' ? `${base}/people` : `${base}/people?${new URLSearchParams({ q: search })}`;
    return request(path, (raw) => notificationRecipientDirectoryCodec.decode(raw).data);
  }
  async function editNotification(id: string, command: unknown): Promise<AdminNotification> {
    return request(`${base}/${encodeURIComponent(id)}`, (raw) => adminNotificationCodec.decode(raw).data, 'PUT', command);
  }

  async function deleteNotification(id: string, command: unknown): Promise<void> {
    await request(`${base}/${encodeURIComponent(id)}`, (raw) => deleteNotificationResultCodec.decode(raw).data, 'DELETE', command);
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
