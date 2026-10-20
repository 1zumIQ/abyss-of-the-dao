import 'server-only';

import {
  readFailurePhase,
  readRuntimeFailureFacts,
  type FailurePhase,
  type RuntimeFailureFacts,
} from '@daoyuan/monitoring/failure-phase';
import type { NotificationErrorCode } from '@daoyuan/notifications/contracts';

export type NotificationFailureSurface = 'api' | 'socket' | 'actor';

export type NotificationFailureLog = Partial<FailurePhase> & Partial<RuntimeFailureFacts> & Readonly<{
  event: 'notification_failure';
  surface: NotificationFailureSurface;
  /** Fixed operation label; never a notification, account or session value. */
  operation: string;
  outcome: 'failed' | 'cancelled' | 'rescheduled';
  errorCode?: NotificationErrorCode;
  status?: number;
}>;

/**
 * One structured record for an unexpected notification failure. Expected domain
 * rejections never reach it. Client cancellation and recovered work are
 * warnings so Workers Issues tracks only real failures.
 */
export function logNotificationFailure(
  record: Readonly<{
    surface: NotificationFailureSurface;
    operation: string;
    errorCode?: NotificationErrorCode;
    status?: number;
    recovered?: boolean;
  }>,
  error?: unknown,
): void {
  try {
    const facts = error === undefined ? undefined : readRuntimeFailureFacts(error);
    const cancelled = facts?.errorType === 'AbortError';
    const log: NotificationFailureLog = {
      event: 'notification_failure',
      surface: record.surface,
      operation: record.operation,
      outcome: record.recovered ? 'rescheduled' : cancelled ? 'cancelled' : 'failed',
      ...(record.errorCode === undefined ? {} : { errorCode: record.errorCode }),
      ...(record.status === undefined ? {} : { status: record.status }),
      ...facts,
      ...(error === undefined ? {} : readFailurePhase(error)),
    };
    const serialized = JSON.stringify(log);
    if (record.recovered || cancelled) console.warn(serialized);
    else console.error(serialized);
  } catch {
    // Diagnostics never replace the notification response.
  }
}
