import 'server-only';

import { readFailurePhase, readRuntimeFailureFacts } from '@daoyuan/monitoring/failure-phase';

type NotificationFailureTarget = Readonly<{
  /** Opaque NotificationUser ID string; never a Discord ID. */
  account?: string;
  notificationId?: string;
  status?: number;
}>;

/**
 * One structured Workers Logs record for an unexpected failure, with its original
 * exception facts. Expected domain rejections never reach it. Returns the failure
 * ID a response can carry to the browser.
 */
export function logNotificationFailure(operation: string, error: unknown, target: NotificationFailureTarget = {}): string {
  const failureId = crypto.randomUUID();
  try {
    console.error(JSON.stringify({
      event: 'notification_failure',
      failureId,
      operation,
      ...target,
      ...readRuntimeFailureFacts(error),
      ...readFailurePhase(error),
    }));
  } catch {
    // Diagnostics never replace the notification response.
  }
  return failureId;
}
