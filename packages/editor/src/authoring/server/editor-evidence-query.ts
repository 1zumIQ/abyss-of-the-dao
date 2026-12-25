import 'server-only';

import {
  workshopAuthoringDrafts,
  workshopPackageVersionWorkflows,
  workshopSubmissionLineage,
  workshopUnpublishedQuotaAllocations,
  workshopValidationRunLineage,
} from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  latestPublicationAttemptSubquery,
  publicationEvidenceSelection,
  releasePublicationEvidenceSubquery,
  type PublicationEvidenceRow,
} from '@daoyuan/publication/server/publication-evidence';
import { reviewDecisionEvidenceSubquery } from '@daoyuan/review/decision-evidence';
import { validationExecutionReportMetadataProjection } from '@daoyuan/validation/server/canonical';
import { validationSnapshotEvidenceSubquery } from '@daoyuan/validation/server/snapshot-evidence';
import { and, eq, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import type { LoadedAuthoringDraftContext } from './draft-read-context';
import { latestAuthoringValidationSubquery } from './publication-read-evidence';

/** The validation, review and publication evidence of one Draft, as persisted. */
export const readEditorEvidenceRow = Effect.fn('editor.read-editor-evidence-row')(function* (
  transaction: WorkshopDatabaseTransaction,
  context: LoadedAuthoringDraftContext,
) {
  const revisedSubmission = alias(workshopSubmissionLineage, 'authoring_revised_submission');
  const decision = reviewDecisionEvidenceSubquery(transaction, 'authoring_review_decision');
  const revisedDecision = reviewDecisionEvidenceSubquery(transaction, 'authoring_revised_decision');
  const { draftId, workItemId, packageRecordId, submissionValidationRunId } = context.row;
  const latestValidation = latestAuthoringValidationSubquery(transaction, submissionValidationRunId
    ? eq(workshopValidationRunLineage.validationRunId, submissionValidationRunId)
    : eq(workshopValidationRunLineage.draftId, draftId));
  const snapshot = validationSnapshotEvidenceSubquery(transaction);
  const publication = releasePublicationEvidenceSubquery(transaction);
  const latestAttempt = latestPublicationAttemptSubquery(transaction, sql`(${packageRecordId})`);

  const [row] = yield* awaitPort(transaction.select({
    validationRunId: latestValidation.validationRunId,
    validationSnapshotId: latestValidation.snapshotId,
    validationRevision: latestValidation.revision,
    validationRulesetVersion: latestValidation.rulesetVersion,
    validationSnapshotHash: latestValidation.snapshotHash,
    validationStatus: latestValidation.status,
    validationReportEnvelope: validationExecutionReportMetadataProjection(
      sql`${latestValidation.reportEnvelope}`,
    ),
    validationReportHash: latestValidation.reportHash,
    validationErrorCount: latestValidation.errorCount,
    validationWarningCount: latestValidation.warningCount,
    validationInfoCount: latestValidation.infoCount,
    validationCreatedAt: latestValidation.createdAt,
    validationStartedAt: latestValidation.startedAt,
    validationCompletedAt: latestValidation.completedAt,
    persistedSnapshotEnvelopeIdentity: snapshot.envelopeIdentity,
    persistedSnapshotHash: snapshot.snapshotHash,
    persistedSnapshotPayloadBytes: snapshot.payloadBytes,
    persistedSnapshotPackageRecordId: snapshot.packageRecordId,
    persistedSnapshotWorkItemId: snapshot.workItemId,
    persistedSnapshotDraftId: snapshot.draftId,
    persistedSnapshotRevision: snapshot.revision,
    persistedSnapshotSourceDraftHash: snapshot.sourceDraftHash,
    decisionId: decision.decisionId,
    decisionOutcome: decision.outcome,
    decisionDetailsEnvelope: decision.detailsEnvelope,
    decisionDetailsHash: decision.detailsHash,
    decidedAt: decision.decidedAt,
    revisedSubmissionId: revisedSubmission.submissionId,
    revisedDecisionId: revisedDecision.decisionId,
    revisedDecisionOutcome: revisedDecision.outcome,
    revisedDecisionDetailsEnvelope: revisedDecision.detailsEnvelope,
    revisedDecisionDetailsHash: revisedDecision.detailsHash,
    revisedDecidedAt: revisedDecision.decidedAt,
    allocationWorkItemId: workshopUnpublishedQuotaAllocations.workItemId,
    // Submission omits unused assets, so the frozen Draft's own count can be larger.
    submittedAssetCount: sql<number | null>`case
      when ${workshopAuthoringDrafts.frozenAt} is not null
        and jsonb_typeof(${workshopSubmissionLineage.contentEnvelope} #> '{data,assets}') = 'object'
      then (
        select count(*)::int
        from jsonb_object_keys(${workshopSubmissionLineage.contentEnvelope} #> '{data,assets}')
      )
    end`,
    ...publicationEvidenceSelection(publication, latestAttempt),
  }).from(workshopAuthoringDrafts).innerJoin(
    workshopPackageVersionWorkflows,
    eq(
      workshopPackageVersionWorkflows.workItemId,
      workshopAuthoringDrafts.workItemId,
    ),
  ).leftJoin(
    latestValidation,
    submissionValidationRunId
      ? eq(latestValidation.validationRunId, submissionValidationRunId)
      : and(
          eq(latestValidation.draftId, workshopAuthoringDrafts.draftId),
          eq(latestValidation.selectionRank, 1),
        ),
  ).leftJoin(
    snapshot,
    eq(snapshot.snapshotId, latestValidation.snapshotId),
  ).leftJoin(
    workshopSubmissionLineage,
    eq(workshopSubmissionLineage.workItemId, workshopPackageVersionWorkflows.workItemId),
  ).leftJoin(
    decision,
    eq(decision.submissionId, workshopSubmissionLineage.submissionId),
  ).leftJoin(
    revisedSubmission,
    eq(
      revisedSubmission.submissionId,
      workshopPackageVersionWorkflows.revisedFromSubmissionId,
    ),
  ).leftJoin(
    revisedDecision,
    eq(revisedDecision.submissionId, revisedSubmission.submissionId),
  ).leftJoin(
    publication,
    eq(publication.submissionId, workshopSubmissionLineage.submissionId),
  ).leftJoin(
    latestAttempt,
    and(
      eq(
        latestAttempt.releasePublicationId,
        publication.releasePublicationId,
      ),
      eq(latestAttempt.selectionRank, 1),
    ),
  ).leftJoin(
    workshopUnpublishedQuotaAllocations,
    eq(
      workshopUnpublishedQuotaAllocations.packageRecordId,
      workshopPackageVersionWorkflows.packageRecordId,
    ),
  ).where(and(
    eq(workshopAuthoringDrafts.draftId, draftId),
    eq(workshopPackageVersionWorkflows.workItemId, workItemId),
  )).limit(1));

  return row;
});

type SelectedEvidenceRow = NonNullable<Effect.Success<ReturnType<typeof readEditorEvidenceRow>>>;
/** A left join also empties computed columns, which their SQL types do not say. */
export type EditorEvidenceRow = Omit<SelectedEvidenceRow, keyof PublicationEvidenceRow | 'validationSnapshotHash'>
  & PublicationEvidenceRow & Readonly<{ validationSnapshotHash: string | null }>;
