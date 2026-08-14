import 'server-only';

import { eq, getTableColumns } from 'drizzle-orm';

import type { WorkshopDatabaseTransaction } from '@/platform/database/contract';
import {
  workshopSubmissions,
  workshopValidationRulesets,
  workshopValidationRuns,
  workshopValidationSnapshots,
} from '@/platform/database/schema';

const submissionLineageSelection = {
  ...getTableColumns(workshopSubmissions),
  snapshotId: workshopValidationSnapshots.snapshotId,
  snapshotHash: workshopValidationSnapshots.snapshotHash,
  snapshotEnvelope: workshopValidationSnapshots.contentEnvelope,
  snapshotPayloadBytes: workshopValidationSnapshots.payloadBytes,
  draftId: workshopValidationSnapshots.draftId,
  revision: workshopValidationSnapshots.revision,
  rulesetVersion: workshopValidationRuns.rulesetVersion,
  rulesetManifestHash: workshopValidationRulesets.manifestHash,
  validationStatus: workshopValidationRuns.status,
  reportEnvelope: workshopValidationRuns.reportEnvelope,
  reportHash: workshopValidationRuns.reportHash,
  contentEnvelope: workshopValidationRuns.submissionCandidateEnvelope,
  payloadBytes: workshopValidationRuns.submissionPayloadBytes,
} as const;

export async function loadWorkshopSubmissionLineage(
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
    .innerJoin(
      workshopValidationRulesets,
      eq(
        workshopValidationRulesets.rulesetVersion,
        workshopValidationRuns.rulesetVersion,
      ),
    )
    .where(eq(workshopSubmissions.submissionId, submissionId));
  const rows = lock
    ? await query.for('update', { of: workshopSubmissions })
    : await query;
  return rows[0];
}

export type WorkshopSubmissionLineage = NonNullable<
  Awaited<ReturnType<typeof loadWorkshopSubmissionLineage>>
>;
