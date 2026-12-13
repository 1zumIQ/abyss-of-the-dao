import 'server-only';

import { eq, getTableColumns } from 'drizzle-orm';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopSubmissions,
  workshopValidationRuns,
  workshopValidationSnapshots,
} from '@daoyuan/database/workshop/schema';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

const submissionLineageSelection = {
  ...getTableColumns(workshopSubmissions),
  snapshotId: workshopValidationSnapshots.snapshotId,
  snapshotHash: workshopValidationSnapshots.snapshotHash,
  snapshotEnvelope: workshopValidationSnapshots.contentEnvelope,
  snapshotPayloadBytes: workshopValidationSnapshots.payloadBytes,
  snapshotPackageRecordId: workshopValidationSnapshots.packageRecordId,
  snapshotWorkItemId: workshopValidationSnapshots.workItemId,
  snapshotDraftId: workshopValidationSnapshots.draftId,
  snapshotRevision: workshopValidationSnapshots.revision,
  snapshotSourceDraftHash: workshopValidationSnapshots.sourceDraftHash,
  rulesetVersion: workshopValidationRuns.rulesetVersion,
  validationStatus: workshopValidationRuns.status,
  reportEnvelope: workshopValidationRuns.reportEnvelope,
  reportHash: workshopValidationRuns.reportHash,
  contentEnvelope: workshopValidationRuns.submissionCandidateEnvelope,
  payloadBytes: workshopValidationRuns.submissionPayloadBytes,
} as const;

export const loadWorkshopSubmissionLineage = Effect.fn('validation.load-workshop-submission-lineage')(function* (
  transaction: WorkshopDatabaseTransaction,
  submissionId: string,
  lock = false,
) {
  const query = transaction.select(submissionLineageSelection)
    .from(workshopSubmissions)
    .innerJoin(
      workshopValidationRuns,
      eq(
        workshopValidationRuns.validationRunId,
        workshopSubmissions.validationRunId,
      ),
    )
    .innerJoin(
      workshopValidationSnapshots,
      eq(
        workshopValidationSnapshots.snapshotId,
        workshopValidationRuns.snapshotId,
      ),
    )
    .where(eq(workshopSubmissions.submissionId, submissionId));
  const rows = lock
    ? (yield* awaitPort(query.for('update', { of: workshopSubmissions })))
    : (yield* awaitPort(query));
  return rows[0];
});

export type WorkshopSubmissionLineage = NonNullable<
  Effect.Success<ReturnType<typeof loadWorkshopSubmissionLineage>>
>;
