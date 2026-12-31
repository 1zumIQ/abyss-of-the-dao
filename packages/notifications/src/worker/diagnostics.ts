import 'server-only';

import { logServerFailure } from '@daoyuan/monitoring/failure-record';
import type { NOTIFICATION_PATHS } from '@daoyuan/notifications/contracts';

export type NotificationSocketChannel = Extract<keyof typeof NOTIFICATION_PATHS, 'feed' | 'user'>;

type NotificationFailureTarget = Readonly<{
  /** Opaque NotificationUser ID string; never a Discord ID. */
  account?: string;
  channel?: NotificationSocketChannel;
  /** The request's Ray ID; for a socket frame, that of the upgrade that opened its socket. */
  rayId?: string;
  /** The validated operation of a socket request. */
  op?: string;
  notificationId?: string;
  status?: number;
}>;

/**
 * One structured Workers Logs record for an unexpected failure, with its original
 * exception facts. Expected domain rejections never reach it. It is the shared
 * server failure record (`@daoyuan/monitoring/failure-record`) that Wiki and
 * Check IP write, under the `notification_failure` event the Notification
 * Worker's filters already use. Returns the failure ID a response can carry
 * to the browser; an error recorded once keeps that record's ID.
 */
export function logNotificationFailure(operation: string, error: unknown, target: NotificationFailureTarget = {}): string {
  return logServerFailure('notifications', { event: 'notification_failure', operation, ...target }, error);
}
