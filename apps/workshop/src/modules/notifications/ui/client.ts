'use client';
import { reportWorkshopClientFailure } from '@/platform/observability/browser-reporter';
import { readWorkshopFailureId } from '@/platform/observability/support';

import {
  adminNotificationCodec,
  adminNotificationListCodec,
  deleteNotificationResultCodec,
  notificationErrorCodec,
  type AdminNotification,
  type AdminNotificationList,
  type NotificationErrorCode,
} from '@daoyuan/notifications/contracts';

export class NotificationAdministrationClientError extends Error {
  constructor(readonly code: NotificationErrorCode, options?: ErrorOptions, readonly failureId: string | null = null) {
    super(code, options);
    this.name = 'NotificationAdministrationClientError';
  }
}

const base = '/workshop/api/admin/notifications';

async function request<Result>(
  path: string,
  decode: (raw: unknown) => Result,
  method = 'GET',
  command?: unknown,
): Promise<Result> {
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
    } catch (cause) { throw new NotificationAdministrationClientError('UNAVAILABLE', { cause }); }
    const failureId = readWorkshopFailureId(response.headers);
    let raw: unknown;
    try { raw = await response.json() as unknown; }
    catch (cause) { throw new NotificationAdministrationClientError('UNAVAILABLE', { cause }, failureId); }
    const error = notificationErrorCodec.currentSchema.safeParse(raw);
    if (error.success) throw new NotificationAdministrationClientError(error.data.data.code, undefined, failureId);
    if (!response.ok) throw new NotificationAdministrationClientError('UNAVAILABLE', { cause: error.error }, failureId);
    try { return decode(raw); }
    catch (cause) { throw new NotificationAdministrationClientError('UNAVAILABLE', { cause }, failureId); }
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
