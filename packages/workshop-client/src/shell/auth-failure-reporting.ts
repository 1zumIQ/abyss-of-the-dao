import type { AuthAdapterFailure } from '@daoyuan/auth/browser';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';

/**
 * Sends a diagnostic-bearing Auth failure through Workshop's consent-gated
 * reporter. Only the stage, cause, status, failure ID and request lifetime
 * travel; credentials and identities never enter Auth diagnostics.
 */
export function reportWorkshopAuthFailure(failure: AuthAdapterFailure): void {
  if (!failure.diagnostics || failure.kind === 'capability-unavailable') return;
  const { error, status, failureId, request } = failure.diagnostics;
  reportWorkshopClientFailure(error, {
    subsystem: 'identity',
    operation: 'browser_auth',
    ...(failureId === undefined ? {} : { failureId }),
    ...(status !== undefined && status >= 400 && status <= 599 ? { httpStatus: status } : {}),
    retryable: failure.kind === 'retryable',
    errorProjection: {
      kind: 'BrowserAuthFailure',
      phase: failure.stage,
      reason: failure.reason,
      ...(request === undefined ? {} : {
        durationMs: request.elapsedMs,
        classification: request.pageHidden ? 'page-hidden' : 'page-visible',
      }),
    },
  }, { logToConsole: false });
}
