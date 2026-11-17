import type { ReleasePublicationStatus } from './release-publication';

export type VisiblePublicationStateFacts = Readonly<{
  aggregateStatus: ReleasePublicationStatus;
  activeAttemptId: string | null;
  activityUpdatedAt: string;
  latestAttemptFailureRetryable: boolean | null;
  latestAttempt: Readonly<{
    attemptId: string;
    status: ReleasePublicationStatus;
  }>;
}>;

/** A start failure and a newly registered retry are visible before execution begins. */
export function projectVisiblePublicationState(facts: VisiblePublicationStateFacts) {
  const { aggregateStatus, activeAttemptId, latestAttempt, latestAttemptFailureRetryable } = facts;
  if ((latestAttempt.status === 'failed') !== (latestAttemptFailureRetryable !== null)) {
    throw new TypeError('Publication attempt failure does not match its status');
  }
  if (aggregateStatus === 'running') {
    if (latestAttempt.status !== 'running' || activeAttemptId !== latestAttempt.attemptId) {
      throw new TypeError('Running publication does not fence its latest attempt');
    }
  } else if (activeAttemptId !== null) {
    throw new TypeError('Inactive publication cannot retain an execution fence');
  } else if (aggregateStatus === 'succeeded') {
    if (latestAttempt.status !== 'succeeded') {
      throw new TypeError('Succeeded publication must end with a succeeded attempt');
    }
  } else if (latestAttempt.status !== 'pending' && latestAttempt.status !== 'failed') {
    throw new TypeError('Inactive publication has an impossible latest attempt');
  }

  return Object.freeze({
    status: latestAttempt.status,
    canRetry: latestAttemptFailureRetryable === true,
    updatedAt: facts.activityUpdatedAt,
  });
}
