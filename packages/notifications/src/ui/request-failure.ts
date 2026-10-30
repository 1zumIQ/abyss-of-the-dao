import { notificationErrorMessage } from './messages';
import { NotificationRequestError } from './notification-request-error';

/** The message key for a failed request; a lost connection is not "something went wrong". */
export function notificationFailureMessage(error: unknown) {
  if (error instanceof NotificationRequestError && error.stage === 'transport') return 'connectionFailed';
  return notificationErrorMessage(error instanceof NotificationRequestError ? error.code : undefined);
}

/**
 * Copyable, locale-free facts of a failed request: operation, stage, code,
 * HTTP status, diagnostic ID and, for writes, the known outcome. Never the
 * notification content, URL or response body.
 */
export function formatNotificationFailure(error: unknown): string {
  if (!(error instanceof NotificationRequestError)) return '';
  return [
    `Operation: notifications.${error.operation}`,
    `Stage: ${error.stage}`,
    `Code: ${error.code}`,
    `HTTP status: ${error.status ?? 'none'}`,
    ...(error.diagnosticId === null ? [] : [`Diagnostic ID: ${error.diagnosticId}`]),
    ...(error.writeOutcome === null ? [] : [`Outcome: ${error.writeOutcome}`]),
  ].join('\n');
}
