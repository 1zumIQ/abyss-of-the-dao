'use client';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';
import { readWorkshopFailureId } from '@daoyuan/workshop-observability/support';
import {
  workshopMutationFailureDetails,
  WorkshopMutationError,
  type WorkshopMutationFailureDetails,
  type WorkshopMutationFailureStage,
} from '@daoyuan/workshop-client/shell/client-http';

import {
  adminNotificationCodec,
  adminNotificationListCodec,
  deleteNotificationResultCodec,
  notificationErrorCodec,
  type AdminNotification,
  type AdminNotificationList,
  type NotificationErrorCode,
} from '@daoyuan/notifications/contracts';

/**
 * A notification request failure with the shared mutation facts, so the
 * shared presenter and copyable details apply to it.
 */
export class NotificationAdministrationClientError extends WorkshopMutationError {
  declare readonly code: NotificationErrorCode;

  constructor(
    code: NotificationErrorCode,
    options?: ErrorOptions,
    failureId: string | null = null,
    status: number | null = null,
    outcomeUnknown = false,
    stage: WorkshopMutationFailureStage = status === null ? 'transport' : 'rejected',
  ) {
    super(code, status, code, outcomeUnknown, failureId, options, stage);
    this.name = 'NotificationAdministrationClientError';
  }

  /** The write committed, but recipients may not see it until discovery is retried. */
  get partial(): boolean {
    return this.code === 'DISCOVERY_UPDATE_FAILED';
  }
}

export type NotificationOperation =
  | 'list_notifications'
  | 'read_notification'
  | 'publish_notification'
  | 'edit_notification'
  | 'delete_notification';

/** Copyable facts of a failed notification request; reads have no state outcome. */
export function notificationFailureDetails(error: unknown, operation: NotificationOperation): WorkshopMutationFailureDetails | null {
  const details = workshopMutationFailureDetails(error, operation);
  if (details === null || !(error instanceof NotificationAdministrationClientError)) return null;
  if (operation === 'list_notifications' || operation === 'read_notification') return { ...details, outcome: null };
  return error.partial ? { ...details, outcome: 'partial' } : details;
}

const base = '/workshop/api/admin/notifications';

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
    const failureId = readWorkshopFailureId(response.headers);
    const unknownAfterResponse = mutating && (response.ok || response.status >= 500);
    let raw: unknown;
    try { raw = await response.json() as unknown; }
    catch (cause) {
      throw new NotificationAdministrationClientError('UNAVAILABLE', { cause }, failureId, response.status, unknownAfterResponse, 'response');
    }
    const error = notificationErrorCodec.currentSchema.safeParse(raw);
    if (error.success) {
      const code = error.data.data.code;
      // A discovery failure follows a committed write, so its outcome is known.
      throw new NotificationAdministrationClientError(
        code, undefined, failureId, response.status,
        mutating && response.status >= 500 && code !== 'DISCOVERY_UPDATE_FAILED',
      );
    }
    if (!response.ok) {
      throw new NotificationAdministrationClientError('UNAVAILABLE', { cause: error.error }, failureId, response.status, unknownAfterResponse);
    }
    try { return decode(raw); }
    catch (cause) { throw new NotificationAdministrationClientError('UNAVAILABLE', { cause }, failureId, response.status, mutating, 'result'); }
  } catch (error) {
    if (error instanceof NotificationAdministrationClientError && error.code === 'UNAVAILABLE') {
      reportWorkshopClientFailure(error, {
        subsystem: 'administration', operation: 'notification_request',
        ...(error.failureId === null ? {} : { failureId: error.failureId }),
      }, { logToConsole: false });
    }
    throw error;
  }
}

export async function loadNotifications(page: number): Promise<AdminNotificationList> {
  return request(`${base}?page=${page}`, (raw) => adminNotificationListCodec.decode(raw).data);
}
export async function loadNotification(id: string): Promise<AdminNotification> {
  return request(`${base}/${encodeURIComponent(id)}`, (raw) => adminNotificationCodec.decode(raw).data);
}
export async function publishNotification(command: unknown): Promise<AdminNotification> {
  return request(base, (raw) => adminNotificationCodec.decode(raw).data, 'POST', command);
}
export async function editNotification(id: string, command: unknown): Promise<AdminNotification> {
  return request(`${base}/${encodeURIComponent(id)}`, (raw) => adminNotificationCodec.decode(raw).data, 'PUT', command);
}

export async function deleteNotification(id: string, command: unknown): Promise<void> {
  await request(`${base}/${encodeURIComponent(id)}`, (raw) => deleteNotificationResultCodec.decode(raw).data, 'DELETE', command);
}
