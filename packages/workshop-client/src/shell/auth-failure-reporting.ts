import { authFailureReason, type AuthAdapterFailure } from '@daoyuan/auth/browser';
import { requestLifetimeProjection } from '@daoyuan/workshop-client/data';
import {
  projectWorkshopError,
  reportWorkshopClientFailure,
  workshopClientFailureDetails,
  type WorkshopClientFailureContext,
} from '@daoyuan/workshop-observability/browser-reporter';
import type { WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';

/**
 * What an Auth failure states about itself, or null for one that is only an
 * answer, such as a session that ended. Only the stage, cause, status, failure
 * ID, the request's path and lifetime, the number of reads and the sign-in
 * state known before travel; credentials and identities never enter Auth
 * diagnostics.
 */
function authFailureFacts(
  failure: AuthAdapterFailure,
): Readonly<{ error: unknown; context: WorkshopClientFailureContext }> | null {
  if (!failure.diagnostics || failure.kind === 'capability-unavailable') return null;
  const { error, status, failureId, request, attempts, sessionBefore } = failure.diagnostics;
  const reason = authFailureReason(failure);
  const context: WorkshopClientFailureContext = {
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
      ...(request === undefined ? {} : requestLifetimeProjection(request)),
    },
  };
  return { error, context };
}

/** Sends a diagnostic-bearing Auth failure through Workshop's consent-gated reporter. */
export function reportWorkshopAuthFailure(failure: AuthAdapterFailure): void {
  const facts = authFailureFacts(failure);
  if (facts !== null) reportWorkshopClientFailure(facts.error, facts.context, { logToConsole: false });
}

/** Copyable facts of an Auth failure a sign-in surface shows; null for one whose message says everything. */
export function workshopAuthFailureDetails(failure: AuthAdapterFailure): WorkshopFailureDetailsData | null {
  const facts = authFailureFacts(failure);
  return facts === null ? null : workshopClientFailureDetails(facts.error, facts.context);
}
