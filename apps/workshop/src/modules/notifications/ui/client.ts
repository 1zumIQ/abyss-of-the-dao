'use client';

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
  constructor(readonly code: NotificationErrorCode) {
    super(code);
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
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { Accept: 'application/json', ...(command ? { 'Content-Type': 'application/json' } : {}) },
      ...(command ? { body: JSON.stringify(command) } : {}),
    });
  } catch { throw new NotificationAdministrationClientError('UNAVAILABLE'); }
  let raw: unknown;
  try { raw = await response.json() as unknown; }
  catch { throw new NotificationAdministrationClientError('UNAVAILABLE'); }
  const error = notificationErrorCodec.currentSchema.safeParse(raw);
  if (error.success) throw new NotificationAdministrationClientError(error.data.data.code);
  if (!response.ok) throw new NotificationAdministrationClientError('UNAVAILABLE');
  try { return decode(raw); }
  catch { throw new NotificationAdministrationClientError('UNAVAILABLE'); }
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
