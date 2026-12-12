import { createContext } from 'react';

import { formatFailureReport } from '@daoyuan/monitoring/failure-report';
import type { DiagnosticsUpload } from '@daoyuan/ui/diagnostics-upload';

import { notificationErrorMessage } from './messages';
import {
  isBrowserReportedNotificationFailure,
  NotificationRequestError,
  type NotificationFailureReporting,
} from './notification-request-error';

/** The app's notification failure reporting, for the views that show failures. */
export const NotificationFailureReportingContext = createContext<NotificationFailureReporting | null>(null);

/** The message key for a failed request; a lost connection is not "something went wrong". */
export function notificationFailureMessage(error: unknown) {
  if (error instanceof NotificationRequestError && error.stage === 'transport') return 'connectionFailed';
  return notificationErrorMessage(error instanceof NotificationRequestError ? error.code : undefined);
}

/** What a failure view offers: the copied report and, when the app can send it, the per-failure upload. */
export type NotificationFailureDiagnostics = Readonly<{
  report: string;
  upload: DiagnosticsUpload | null;
}>;

/**
 * The canonical copied report of a failed request: the app's diagnostic ID,
 * operation, stage, code, outcome, HTTP status and the server's failure ID when
 * it differs. Never the notification content, URL or response body. With the
 * app's reporting, the reference is the ID its upload carries; only a failure
 * the center reports offers the upload.
 */
export function notificationFailureDiagnostics(
  error: unknown,
  reporting: NotificationFailureReporting | null,
): NotificationFailureDiagnostics {
  if (!(error instanceof NotificationRequestError)) return { report: '', upload: null };
  const handle = reporting?.handle(error) ?? null;
  const outcome = error.writeOutcome;
  const input = {
    reference: handle === null ? error.diagnosticId : handle.failureId,
    time: handle?.occurredAt ?? null,
    operation: `notifications.${error.operation}`,
    stage: error.stage,
    code: error.code,
    // A rejection below 500 proves the write was not applied.
    outcome: outcome === 'not_applied' ? 'rejected' : outcome,
    httpStatus: error.status,
    serverFailureId: error.failureId,
    error,
  };
  return {
    report: reporting === null ? formatFailureReport(input) : reporting.format(input),
    // Only a failure the center reports can be sent: an expected rejection, or
    // one the server recorded under its own ID, stays copy-only.
    upload: isBrowserReportedNotificationFailure(error) ? handle?.upload ?? null : null,
  };
}
