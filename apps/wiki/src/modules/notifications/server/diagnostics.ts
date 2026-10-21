import 'server-only';

import {
  readFailurePhase,
  readRuntimeFailureFacts,
  type FailurePhase,
  type RuntimeFailureFacts,
} from '@daoyuan/monitoring/failure-phase';
import type { NotificationErrorCode } from '@daoyuan/notifications/contracts';

import { logWikiServerFailure } from '@/platform/observability/server-failure';

export type NotificationFailureSurface = 'api' | 'socket' | 'actor';

type NotificationFailureTarget = Readonly<{
  /** InboxActor ID string; equals `$workers.durableObjectId` of that inbox's invocations. */
  accountKey?: string;
  actorId?: string;
  notificationId?: string;
  /** Counts from work already performed; never notification contents or read IDs. */
  workload?: Readonly<Record<string, number>>;
}>;

export type NotificationFailureLog = Partial<FailurePhase> & Partial<RuntimeFailureFacts> & NotificationFailureTarget & Readonly<{
  event: 'notification_failure';
  surface: NotificationFailureSurface;
  /** Fixed operation label. */
  operation: string;
  outcome: 'failed' | 'cancelled' | 'rescheduled';
  errorCode?: NotificationErrorCode;
  status?: number;
}>;

/**
 * One structured record for an unexpected notification failure, with its target
 * and original exception. Expected domain rejections never reach it. Client
 * cancellation and recovered work are warnings so Workers Issues tracks only
 * real failures.
 */
export function logNotificationFailure(
  record: NotificationFailureTarget & Readonly<{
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
      ...(record.accountKey === undefined ? {} : { accountKey: record.accountKey }),
      ...(record.actorId === undefined ? {} : { actorId: record.actorId }),
      ...(record.notificationId === undefined ? {} : { notificationId: record.notificationId }),
      ...(record.workload === undefined ? {} : { workload: { ...record.workload } }),
      ...facts,
      ...(error === undefined ? {} : readFailurePhase(error)),
    };
    if (record.recovered || cancelled) console.warn(JSON.stringify(log));
    else logWikiServerFailure(log, error);
  } catch {
    // Diagnostics never replace the notification response.
  }
}
