import 'server-only';

import { publicationRetryAvailableAt } from '@/modules/publication/server/retry-availability';
import { workshopPublicationAttempts, workshopReleasePublications } from '@/platform/database/schema/publication';
import { workshopValidationRunLineage } from '@/platform/database/schema/projections';
import type { WorkshopDatabaseTransaction } from '@/platform/database/server/client';
import { sql, type SQL } from 'drizzle-orm';

import { authoringReadIntegrityFailure } from './draft-read-context';
import { projectAuthorPublication } from './publication-projection';

export type AuthoringPublicationEvidenceRow = Readonly<{
  releasePublicationId: string | null;
  publicationVersion: string | null;
  publicationStatus: 'pending' | 'running' | 'failed' | 'succeeded' | null;
  publicationLeaseGeneration: number | null;
  publicationActiveAttemptId: string | null;
  publicationActiveWorkflowRunId: string | null;
  publicationLeaseExpired: boolean | null;
  publicationRetryAvailableAt: string | null;
  publicationCreatedAt: Date | null;
  publicationActivityUpdatedAt: Date | null;
  attemptId: string | null;
  attemptStatus: 'pending' | 'running' | 'failed' | 'succeeded' | null;
  attemptGeneration: number | null;
  attemptWorkflowRunId: string | null;
  attemptFailureEnvelope: unknown;
  attemptFailureHash: string | null;
}>;

export function latestAuthoringValidationSubquery(
  transaction: WorkshopDatabaseTransaction,
  condition?: SQL,
) {
  return transaction.select({
    validationRunId: workshopValidationRunLineage.validationRunId,
    snapshotId: workshopValidationRunLineage.snapshotId,
    draftId: workshopValidationRunLineage.draftId,
    revision: workshopValidationRunLineage.revision,
    rulesetVersion: workshopValidationRunLineage.rulesetVersion,
    snapshotHash: workshopValidationRunLineage.snapshotHash,
    status: workshopValidationRunLineage.status,
    reportEnvelope: workshopValidationRunLineage.reportEnvelope,
    reportHash: workshopValidationRunLineage.reportHash,
    errorCount: workshopValidationRunLineage.errorCount,
    warningCount: workshopValidationRunLineage.warningCount,
    infoCount: workshopValidationRunLineage.infoCount,
    createdAt: workshopValidationRunLineage.createdAt,
    startedAt: workshopValidationRunLineage.startedAt,
    completedAt: workshopValidationRunLineage.completedAt,
    updatedAt: workshopValidationRunLineage.updatedAt,
    selectionRank: sql<number>`row_number() over (
      partition by ${workshopValidationRunLineage.draftId}
      order by ${workshopValidationRunLineage.createdAt} desc,
        ${workshopValidationRunLineage.validationRunId} desc
    )`.as('validation_selection_rank'),
  }).from(workshopValidationRunLineage).where(condition).as('authoring_latest_validation_runs');
}

export function latestAuthoringPublicationAttemptSubquery(
  transaction: WorkshopDatabaseTransaction,
  condition?: SQL,
) {
  return transaction.select({
    releasePublicationId: workshopPublicationAttempts.releasePublicationId,
    attemptId: workshopPublicationAttempts.attemptId,
    status: workshopPublicationAttempts.status,
    generation: workshopPublicationAttempts.generation,
    workflowRunId: workshopPublicationAttempts.workflowRunId,
    updatedAt: workshopPublicationAttempts.updatedAt,
    failureEnvelope: workshopPublicationAttempts.failureEnvelope,
    failureHash: workshopPublicationAttempts.failureHash,
    selectionRank: sql<number>`row_number() over (
      partition by ${workshopPublicationAttempts.releasePublicationId}
      order by ${workshopPublicationAttempts.createdAt} desc,
        ${workshopPublicationAttempts.attemptId} desc
    )`.as('attempt_selection_rank'),
  }).from(workshopPublicationAttempts).where(condition).as('authoring_latest_publication_attempts');
}

export function authoringPublicationEvidenceSelection(
  latestAttempt: ReturnType<typeof latestAuthoringPublicationAttemptSubquery>,
) {
  return {
    releasePublicationId: workshopReleasePublications.releasePublicationId,
    publicationVersion: workshopReleasePublications.version,
    publicationStatus: workshopReleasePublications.status,
    publicationLeaseGeneration: workshopReleasePublications.leaseGeneration,
    publicationActiveAttemptId: workshopReleasePublications.activeAttemptId,
    publicationActiveWorkflowRunId: workshopReleasePublications.activeWorkflowRunId,
    publicationLeaseExpired: sql<boolean | null>`case
      when ${workshopReleasePublications.leaseExpiresAt} is null then null
      else ${workshopReleasePublications.leaseExpiresAt} <= statement_timestamp()
    end`,
    publicationRetryAvailableAt: publicationRetryAvailableAt(),
    publicationCreatedAt: workshopReleasePublications.createdAt,
    publicationActivityUpdatedAt: sql<Date | null>`greatest(
      ${workshopReleasePublications.updatedAt},
      ${latestAttempt.updatedAt}
    )`.mapWith(workshopReleasePublications.updatedAt),
    attemptId: latestAttempt.attemptId,
    attemptStatus: latestAttempt.status,
    attemptGeneration: latestAttempt.generation,
    attemptWorkflowRunId: latestAttempt.workflowRunId,
    attemptFailureEnvelope: latestAttempt.failureEnvelope,
    attemptFailureHash: latestAttempt.failureHash,
  };
}

export function projectAuthoringPublication(row: AuthoringPublicationEvidenceRow) {
  if (row.releasePublicationId === null) return null;
  if (
    !row.publicationVersion
    || !row.publicationStatus
    || row.publicationLeaseGeneration === null
    || !row.publicationCreatedAt
    || !row.publicationActivityUpdatedAt
    || !row.attemptId
    || !row.attemptStatus
  ) {
    return authoringReadIntegrityFailure('Workshop publication lineage is incomplete', {
      releasePublicationId: row.releasePublicationId,
    });
  }
  try {
    return projectAuthorPublication({
      releasePublicationId: row.releasePublicationId,
      version: row.publicationVersion,
      createdAt: row.publicationCreatedAt.toISOString(),
      failureEnvelope: row.attemptFailureEnvelope,
      failureHash: row.attemptFailureHash,
      visibleState: {
        aggregateStatus: row.publicationStatus,
        leaseGeneration: row.publicationLeaseGeneration,
        activeAttemptId: row.publicationActiveAttemptId,
        activeWorkflowRunId: row.publicationActiveWorkflowRunId,
        leaseExpired: row.publicationLeaseExpired,
        retryAvailableAt: row.publicationRetryAvailableAt,
        activityUpdatedAt: row.publicationActivityUpdatedAt.toISOString(),
        latestAttempt: {
          attemptId: row.attemptId,
          status: row.attemptStatus,
          generation: row.attemptGeneration,
          workflowRunId: row.attemptWorkflowRunId,
        },
      },
    });
  } catch (cause) {
    return authoringReadIntegrityFailure(
      'Workshop publication state is not current-readable',
      { cause, releasePublicationId: row.releasePublicationId },
    );
  }
}
