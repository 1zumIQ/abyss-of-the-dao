import 'server-only';

import { workshopValidationRunLineage } from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type { PublicationEvidenceRow } from '@daoyuan/publication/server/publication-evidence';
import { sql, type SQL } from 'drizzle-orm';

import { authoringReadIntegrityFailure } from './draft-read-context';
import { projectAuthorPublication } from './publication-projection';

/** Runs ranked newest first per Draft among those `condition` admits; the ranking reads no other run. */
export function latestAuthoringValidationSubquery(
  transaction: WorkshopDatabaseTransaction,
  condition: SQL,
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

export function projectAuthoringPublication(row: PublicationEvidenceRow) {
  if (row.releasePublicationId === null) return null;
  if (
    !row.publicationVersion
    || !row.publicationStatus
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
        activeAttemptId: row.publicationActiveAttemptId,
        activityUpdatedAt: row.publicationActivityUpdatedAt.toISOString(),
        latestAttempt: {
          attemptId: row.attemptId,
          status: row.attemptStatus,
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
