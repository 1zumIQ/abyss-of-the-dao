import type { FailureOutcome } from '@daoyuan/monitoring/failure-facts';
import type { FailureReportInput } from '@daoyuan/monitoring/failure-report';
import { requestFailureOutcome, requestFailureStage, type RequestFailureReason, type RequestFailureStage } from '@daoyuan/monitoring/request-failure';
import type { NotificationErrorCode } from '@daoyuan/notifications/contracts';
import type { DiagnosticsUpload } from '@daoyuan/ui/diagnostics-upload';

export type NotificationRequestOperation =
  | 'read_list'
  | 'read_history'
  | 'read_detail'
  | 'vote'
  | 'acknowledge'
  | 'dismiss'
  | 'restore';

/**
 * How a channel request failed, in the shared request words. Socket frames
 * arrive whole or not at all, so no answer is ever interrupted or not JSON.
 */
export type NotificationRequestFailureReason = Extract<RequestFailureReason,
  'request-failed' | 'response-incompatible' | 'http-status'
>;

const WRITE_OPERATIONS: ReadonlySet<NotificationRequestOperation> = new Set(['vote', 'acknowledge', 'dismiss', 'restore']);

export class NotificationRequestError extends Error {
  readonly _tag = 'NotificationRequestError';
  readonly reason: NotificationRequestFailureReason;
  readonly stage: RequestFailureStage;
  readonly operation: NotificationRequestOperation;
  /** The server record's failure ID, when the response named one. */
  readonly failureId: string | null;
  /** The ID shown to the user: the server's, or the browser report's once reported. */
  diagnosticId: string | null;
  /**
   * For an unconfirmed vote: whether the poll was reread afterwards, so it
   * shows the saved choices (`reread`), or that read failed too (`failed`).
   */
  voteRecovery: 'reread' | 'failed' | null = null;

  constructor(
    readonly code: NotificationErrorCode,
    readonly status: number | null,
    options: ErrorOptions & Readonly<{
      reason: NotificationRequestFailureReason;
      operation: NotificationRequestOperation;
      failureId?: string | null;
    }>,
  ) {
    super(code, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'NotificationRequestError';
    this.reason = options.reason;
    this.stage = requestFailureStage(options.reason);
    this.operation = options.operation;
    this.failureId = options.failureId ?? null;
    this.diagnosticId = this.failureId;
  }

  /** The operation's name in uploaded events and copied reports, which support joins by it. */
  get reportOperation(): `notifications_${NotificationRequestOperation}` {
    return `notifications_${this.operation}`;
  }

  /** A write's state effect in the words every failure record and copied report uses; `null` for a read. */
  get outcome(): FailureOutcome | null {
    return WRITE_OPERATIONS.has(this.operation) ? notificationWriteOutcome(this) : null;
  }
}

/** Whether a failed write is known not to have been applied; an error of another kind proves nothing. */
export function notificationWriteOutcome(error: unknown): Extract<FailureOutcome, 'rejected' | 'unknown'> {
  return error instanceof NotificationRequestError ? requestFailureOutcome(error.reason, error.status) : 'unknown';
}

/** Records unexpected failures; apps pass their consented browser reporter. */
export type NotificationFailureRecorder = Readonly<{
  /** Reports the failure once and returns the browser report's diagnostic ID, if any. */
  report(error: NotificationRequestError): string | null;
}>;

/** The reference of one failure the center shows, and the send that uploads it under that ID. */
export type NotificationFailureHandle = Readonly<{
  /** The browser report's diagnostic ID: the copied reference and the uploaded event's ID. */
  failureId: string | null;
  /** When the failure was first described, in epoch milliseconds. */
  occurredAt: number;
  /**
   * Sends this failure once the user turns diagnostics on; nothing is sent
   * before. Null when the app cannot send it.
   */
  upload: DiagnosticsUpload | null;
}>;

/** The copied report's facts; the app adds its own identity, runtime and release. */
export type NotificationFailureReportInput = Omit<FailureReportInput, 'app' | 'runtime' | 'release'> & Readonly<{
  error: NotificationRequestError;
}>;

/**
 * The app's browser reporting for notification failures. The center records
 * unexpected failures, shows each failure under the app's diagnostic ID and,
 * where a failure blocks the view, offers to send it under that same ID.
 */
export type NotificationFailureReporting = NotificationFailureRecorder & Readonly<{
  /** One handle per error, so re-renders keep its diagnostic ID, time and upload identity. */
  handle(error: NotificationRequestError): NotificationFailureHandle;
  /** The app's canonical copied report, naming the app, runtime and release. */
  format(input: NotificationFailureReportInput): string;
}>;

/**
 * Whether the browser reports this failure: an unexpected one the notification
 * server did not already record under its own failure ID. Only these can be
 * sent on request.
 */
export function isBrowserReportedNotificationFailure(error: NotificationRequestError): boolean {
  return error.failureId === null && isUnexpectedNotificationFailure(error);
}

function isUnexpectedNotificationFailure(error: NotificationRequestError): boolean {
  if (error.reason === 'response-incompatible') return true;
  if (error.status !== null && error.status >= 500) return true;
  // A read that cannot reach the server is ordinary offline state; a write is not.
  return error.reason === 'request-failed' && WRITE_OPERATIONS.has(error.operation);
}
