import 'server-only';

import {
  readFailurePhase,
  readRuntimeFailureFacts,
  type FailurePhase,
  type RuntimeFailureFacts,
} from '@daoyuan/monitoring/failure-phase';
import type { NotificationErrorCode } from '@daoyuan/notifications/contracts';

/** How the deployment that runs the notification backend records failures. */
export type NotificationFailureRecorder = Readonly<{
  /** Writes one error record with its original exception and returns its failure ID. */
  write(record: Readonly<Record<string, unknown> & { event: string }>, error?: unknown): string;
  /** The response header that carries a failure ID to the browser. */
  failureIdHeader: string;
}>;

export type NotificationFailureSurface = 'api' | 'socket' | 'actor';

type NotificationFailureTarget = Readonly<{
  /** InboxActor ID string; equals `$workers.durableObjectId` of that inbox's invocations. */
  accountKey?: string;
  actorId?: string;
  notificationId?: string;
  /** Counts from work already performed; never notification contents or read IDs. */
  workload?: Readonly<Record<string, number>>;
  /** Platform Alarm delivery; `null` when the runtime did not provide it. */
  alarm?: Readonly<{ retryCount: number | null; finalAttempt: boolean | null }>;
}>;

type NotificationFailureLog = Partial<FailurePhase> & Partial<RuntimeFailureFacts> & NotificationFailureTarget & Readonly<{
  event: 'notification_failure';
  surface: NotificationFailureSurface;
  /** Fixed operation label. */
  operation: string;
  outcome: 'failed' | 'cancelled' | 'rescheduled' | 'retrying';
  errorCode?: NotificationErrorCode;
  status?: number;
}>;

/**
 * One structured record for an unexpected notification failure, with its target
 * and original exception. Expected domain rejections never reach it. Client
 * cancellation and recovered work are warnings so Workers Issues tracks only
 * real failures. A platform-retried Alarm is a warning until its final attempt.
 * Returns the failure ID of an error record, which a 503 response can carry.
 */
export function logNotificationFailure(
  recorder: NotificationFailureRecorder,
  record: NotificationFailureTarget & Readonly<{
    surface: NotificationFailureSurface;
    operation: string;
    errorCode?: NotificationErrorCode;
    status?: number;
    recovered?: boolean;
    /** The platform retries this delivery, so the failure is not yet terminal. */
    retrying?: boolean;
  }>,
  error?: unknown,
): string | undefined {
  try {
    const facts = error === undefined ? undefined : readRuntimeFailureFacts(error);
    const cancelled = facts?.errorType === 'AbortError';
    const log: NotificationFailureLog = {
      event: 'notification_failure',
      surface: record.surface,
      operation: record.operation,
      outcome: record.recovered ? 'rescheduled' : record.retrying ? 'retrying' : cancelled ? 'cancelled' : 'failed',
      ...(record.errorCode === undefined ? {} : { errorCode: record.errorCode }),
      ...(record.status === undefined ? {} : { status: record.status }),
      ...(record.accountKey === undefined ? {} : { accountKey: record.accountKey }),
      ...(record.actorId === undefined ? {} : { actorId: record.actorId }),
      ...(record.notificationId === undefined ? {} : { notificationId: record.notificationId }),
      ...(record.workload === undefined ? {} : { workload: { ...record.workload } }),
      ...(record.alarm === undefined ? {} : { alarm: { ...record.alarm } }),
      ...facts,
      ...(error === undefined ? {} : readFailurePhase(error)),
    };
    if (record.recovered || record.retrying || cancelled) {
      console.warn(JSON.stringify(log));
      return undefined;
    }
    return recorder.write(log, error);
  } catch {
    // Diagnostics never replace the notification response.
    return undefined;
  }
}
