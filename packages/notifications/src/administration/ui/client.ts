'use client';
import * as Effect from 'effect/Effect';

import { runPromise } from '@daoyuan/effect-kit/run';
import type { FailureOutcome } from '@daoyuan/monitoring/failure-facts';
import { readFailureIdHeader, readRayIdHeader } from '@daoyuan/monitoring/failure-reference';
import { readResponseJson, requestFailureOutcome, requestFailureStage, type RequestFailureReason, type RequestFailureStage } from '@daoyuan/monitoring/request-failure';
import { observeRequestLifetime } from '@daoyuan/monitoring/request-lifetime';
import {
  adminAnnouncementPageCodec,
  adminMessageListCodec,
  adminSenderListCodec,
  pauseSenderCommandCodec,
  adminNotificationCodec,
  deleteNotificationResultCodec,
  encodeAdminAnnouncementQuery,
  encodeAdminMessageQuery,
  notificationErrorCodec,
  notificationRecipientDirectoryCodec,
  notificationRecipientSearchCodec,
  notificationSendResultCodec,
  retractNotificationsCommandCodec,
  retractNotificationsResultCodec,
  type AdminAnnouncementPage,
  type AdminAnnouncementQuery,
  type AdminMessageList,
  type AdminMessageListQuery,
  type AdminNotification,
  type NotificationAdministrationOperation,
  type NotificationErrorCode,
  type PauseSenderCommand,
  type RetractNotificationsCommand,
} from '@daoyuan/notifications/contracts';
import type {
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
    /** The request writes, so a failure may leave its effect unknown. */
    private readonly mutates = false,
    readonly reason: RequestFailureReason = status === null ? 'request-failed' : 'http-status',
  ) {
    super(code, options);
    this.name = 'NotificationAdministrationClientError';
    this.stage = requestFailureStage(reason);
  }

  /** The write may have been applied; a read never leaves this open. */
  get outcomeUnknown(): boolean {
    return this.mutates && requestFailureOutcome(this.reason, this.status) === 'unknown';
  }
}

/** The declared failure of a client call, which the client already filed; anything else is a defect. */
export function declareClientFailure(raised: unknown): NotificationAdministrationClientError | undefined {
  return raised instanceof NotificationAdministrationClientError ? raised : undefined;
}

export type NotificationAdministrationClient = ReturnType<typeof createNotificationAdministrationClient>;

/** The administration API client over the delivery's path and failure reporting. */
export function createNotificationAdministrationClient(host: Pick<
  NotificationAdministrationHost,
  'apiPath' | 'recordFailure'
>) {
  const base = host.apiPath;

  /** `operation` is the server record's name for the request, which its failure report carries too. */
  function exchange<Result>(
    operation: `notifications_${NotificationAdministrationOperation}`,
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
        cause?: unknown,
      ) => fail(new NotificationAdministrationClientError(
        code, cause === undefined ? undefined : { cause }, failureId, response.status, mutating, reason,
      ), { requestId });
      const raw = yield* readResponseJson(response).pipe(Effect.catch(({ reason, cause }) => (
        // An error status stays the answer; the unreadable body is only its cause.
        failed('UNAVAILABLE', response.ok ? reason : 'http-status', cause)
      )));
      const error = notificationErrorCodec.currentSchema.safeParse(raw);
      if (error.success) return yield* failed(error.data.data.code, 'http-status');
      if (!response.ok) return yield* failed('UNAVAILABLE', 'http-status', error.error);
      return yield* Effect.try({ try: () => decode(raw), catch: (cause) => cause }).pipe(
        Effect.catch((cause) => failed('UNAVAILABLE', 'response-incompatible', cause)),
      );
    });
  }

  function request<Result>(
    operation: `notifications_${NotificationAdministrationOperation}`,
    path: string,
    decode: (raw: unknown) => Result,
    method?: string,
    command?: unknown,
  ): Promise<Result> {
    return runPromise(exchange(operation, path, decode, method, command));
  }

  function listPath(path: string, parameters: URLSearchParams): string {
    return parameters.size === 0 ? path : `${path}?${parameters}`;
  }

  function loadAnnouncements(query: AdminAnnouncementQuery): Promise<AdminAnnouncementPage> {
    return request('notifications_announcements', listPath(base, encodeAdminAnnouncementQuery(query)), (raw) => adminAnnouncementPageCodec.decode(raw).data);
  }
  function loadMessages(query: AdminMessageListQuery): Promise<AdminMessageList> {
    return request('notifications_messages', listPath(`${base}/messages`, encodeAdminMessageQuery(query)), (raw) => adminMessageListCodec.decode(raw).data);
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
  function loadRecipientDirectory() {
    return request('notifications_recipients', `${base}/people`, (raw) => notificationRecipientDirectoryCodec.decode(raw).data);
  }
  function searchRecipients(search: string) {
    const path = `${base}/people?${new URLSearchParams({ q: search })}`;
    return request('notifications_recipients', path, (raw) => notificationRecipientSearchCodec.decode(raw).data.people);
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

  return Object.freeze({
    loadAnnouncements,
    loadMessages,
    retractNotifications,
    loadNotification,
    sendNotification,
    loadSenders,
    pauseSender,
    loadRecipientDirectory,
    searchRecipients,
    editNotification,
    deleteNotification,
  });
}
