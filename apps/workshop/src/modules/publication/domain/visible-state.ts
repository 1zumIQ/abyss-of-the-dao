import type { ReleasePublicationStatus } from './release-publication';

export type VisiblePublicationState = Readonly<{
  status: ReleasePublicationStatus;
  canRetry: boolean;
  retryAvailableAt: string | null;
  updatedAt: string;
}>;

export type VisiblePublicationStateFacts = Readonly<{
  aggregateStatus: ReleasePublicationStatus;
  leaseGeneration: number;
  activeAttemptId: string | null;
  activeWorkflowRunId: string | null;
  leaseExpired: boolean | null;
  retryAvailableAt: string | null;
  activityUpdatedAt: string;
  latestAttemptFailureRetryable: boolean | null;
  latestAttempt: Readonly<{
    attemptId: string;
    status: ReleasePublicationStatus;
    generation: number | null;
    workflowRunId: string | null;
  }>;
}>;

/**
 * Projects the user-visible lifecycle without changing the aggregate's
 * execution semantics. Start failure and retry registration intentionally
 * leave short legal windows in which aggregate and latest-attempt status differ.
 */
export function projectVisiblePublicationState(
  facts: VisiblePublicationStateFacts,
): VisiblePublicationState {
  const updatedAt = facts.activityUpdatedAt;
  if (
    facts.latestAttempt.status === 'failed'
      ? facts.latestAttemptFailureRetryable === null
      : facts.latestAttemptFailureRetryable !== null
  ) {
    throw new TypeError('Publication attempt failure does not match its status');
  }
  const hasActiveFence = facts.activeAttemptId !== null
    || facts.activeWorkflowRunId !== null
    || facts.leaseExpired !== null;

  if (facts.aggregateStatus === 'running') {
    const attempt = facts.latestAttempt;
    if (
      attempt.status !== 'running'
      || facts.activeAttemptId !== attempt.attemptId
      || facts.activeWorkflowRunId !== attempt.workflowRunId
      || facts.leaseGeneration !== attempt.generation
      || facts.leaseExpired === null
    ) {
      throw new TypeError('Running publication does not fence its latest attempt');
    }
    const retryAvailableAt = facts.leaseExpired
      ? facts.retryAvailableAt
      : null;
    return Object.freeze({
      status: 'running',
      canRetry: facts.leaseExpired && retryAvailableAt === null,
      retryAvailableAt,
      updatedAt,
    });
  }

  if (hasActiveFence) {
    throw new TypeError('Inactive publication cannot retain an execution fence');
  }

  if (facts.aggregateStatus === 'succeeded') {
    if (facts.latestAttempt.status !== 'succeeded') {
      throw new TypeError('Succeeded publication must end with a succeeded attempt');
    }
    if (facts.retryAvailableAt !== null) {
      throw new TypeError('Succeeded publication cannot retain a retry lease');
    }
    return Object.freeze({
      status: 'succeeded',
      canRetry: false,
      retryAvailableAt: null,
      updatedAt,
    });
  }

  if (
    facts.latestAttempt.status !== 'pending'
    && facts.latestAttempt.status !== 'failed'
  ) {
    throw new TypeError('Inactive publication has an impossible latest attempt');
  }

  return Object.freeze({
    status: facts.latestAttempt.status,
    canRetry: facts.retryAvailableAt === null
      && (
        facts.latestAttempt.status === 'pending'
        || facts.latestAttemptFailureRetryable === true
      ),
    retryAvailableAt: facts.retryAvailableAt,
    updatedAt,
  });
}
