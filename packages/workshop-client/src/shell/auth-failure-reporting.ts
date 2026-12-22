import { authFailureReason, type AuthAdapterFailure } from '@daoyuan/auth/browser';
import { projectWorkshopError, reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';

/**
 * Sends a diagnostic-bearing Auth failure through Workshop's consent-gated
 * reporter. Only the stage, cause, status, failure ID, the request's path and
 * lifetime, the number of reads and the sign-in state known before travel;
 * credentials and identities never enter Auth diagnostics.
 */
export function reportWorkshopAuthFailure(failure: AuthAdapterFailure): void {
  if (!failure.diagnostics || failure.kind === 'capability-unavailable') return;
  const { error, status, failureId, request, attempts, sessionBefore } = failure.diagnostics;
  const reason = authFailureReason(failure);
  reportWorkshopClientFailure(error, {
    subsystem: 'identity',
    operation: 'browser_auth',
    ...(failureId === undefined ? {} : { failureId }),
    ...(status !== undefined && status >= 200 && status <= 599 ? { httpStatus: status } : {}),
    ...(request === undefined ? {} : { endpoint: request.endpoint }),
    ...(attempts === undefined ? {} : { attempt: attempts }),
    retryable: failure.kind === 'retryable',
    errorProjection: {
      // A flow that threw has no Auth reason; its exception decides the group.
      ...(reason === undefined ? projectWorkshopError(error) : { kind: 'BrowserAuthFailure', reason }),
      phase: failure.stage,
      ...(sessionBefore === undefined ? {} : { sessionBefore }),
      ...(request === undefined ? {} : {
        durationMs: request.elapsedMs,
        classification: request.pageHidden ? 'page-hidden' : 'page-visible',
      }),
    },
  }, { logToConsole: false });
}
