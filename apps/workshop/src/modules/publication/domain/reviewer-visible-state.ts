import type { ReleasePublicationStatus } from './release-publication';

export type ReviewerVisiblePublicationState = Readonly<{
  status: ReleasePublicationStatus;
  canRetry: boolean;
  updatedAt: string;
}>;

export type ReviewerVisiblePublicationStateFacts = Readonly<{
  aggregateStatus: ReleasePublicationStatus;
  leaseGeneration: number;
  activeAttemptId: string | null;
  activeWorkflowRunId: string | null;
  leaseExpired: boolean | null;
  publicationUpdatedAt: string;
  latestAttempt: Readonly<{
    attemptId: string;
    status: ReleasePublicationStatus;
    generation: number | null;
    workflowRunId: string | null;
    updatedAt: string;
  }>;
}>;

function latestActivity(publicationUpdatedAt: string, attemptUpdatedAt: string): string {
  const publicationTime = Date.parse(publicationUpdatedAt);
  const attemptTime = Date.parse(attemptUpdatedAt);
  if (!Number.isFinite(publicationTime) || !Number.isFinite(attemptTime)) {
    throw new TypeError('Publication activity timestamps are invalid');
  }
  return publicationTime >= attemptTime ? publicationUpdatedAt : attemptUpdatedAt;
}

/**
 * Projects the reviewer-facing lifecycle without changing the aggregate's
 * execution semantics. Start failure and retry registration intentionally
 * leave short legal windows in which aggregate and latest-attempt status differ.
 */
export function projectReviewerVisiblePublicationState(
  facts: ReviewerVisiblePublicationStateFacts,
): ReviewerVisiblePublicationState {
  const updatedAt = latestActivity(
    facts.publicationUpdatedAt,
    facts.latestAttempt.updatedAt,
  );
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
    return Object.freeze({
      status: 'running',
      canRetry: facts.leaseExpired,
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
    return Object.freeze({ status: 'succeeded', canRetry: false, updatedAt });
  }

  if (
    facts.latestAttempt.status !== 'pending'
    && facts.latestAttempt.status !== 'failed'
  ) {
    throw new TypeError('Inactive publication has an impossible latest attempt');
  }

  return Object.freeze({
    status: facts.latestAttempt.status,
    canRetry: true,
    updatedAt,
  });
}
