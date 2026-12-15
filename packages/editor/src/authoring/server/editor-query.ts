import 'server-only';

import {
  authoringModeSection,
  type WorkshopAuthoringMode,
  WORKSHOP_EDITOR_VALIDATION_FINDINGS_PAGE_SIZE,
  workshopAuthoringEditorReadModelSchemaV1,
  workshopAuthoringValidationFindingsPageSchemaV1,
  type WorkshopAuthoringValidationReadModelV1,
} from '@daoyuan/editor/authoring/domain';

import type {
  AuthoringDraftReadSelection,
} from '@daoyuan/editor/drafts/draft-read-projection';
import { hasWorkshopCapability, type WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import { reviewDecisionDetailsCodec } from '@daoyuan/review/domain';
import type { ValidationExecutionReportDataV1 } from '@daoyuan/validation/domain';
import {
  assertValidationSnapshotIdentityMatchesRow,
  decodeValidationExecutionReport,
  decodeValidationExecutionReportMetadata,
  decodeValidationSnapshotIdentity,
  sha256CanonicalJson,
  validationExecutionReportMetadataProjection,
  type ValidationExecutionReportMetadata,
  type ValidationSnapshotIdentity,
  type ValidationSnapshotIdentityRow,
} from '@daoyuan/validation/server/canonical';
import {
  validationSnapshotEvidenceIdentitySelection,
  validationSnapshotEvidenceSubquery,
} from '@daoyuan/validation/server/snapshot-evidence';
import type {
  WorkshopValidationCatalogPort,
} from '@daoyuan/validation/server/catalog';
import {
  ACTIVE_WORKSHOP_VALIDATION_RULESET_VERSION,
} from '@daoyuan/rules/submission/ruleset-version';
import {
  workshopAuthoringDrafts,
  workshopPackageVersionWorkflows,
  workshopUnpublishedQuotaAllocations,
} from '@daoyuan/database/workshop/schema';
import { workshopSubmissionLineage } from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  latestPublicationAttemptSubquery,
  publicationEvidenceSelection,
  releasePublicationEvidenceSubquery,
  type PublicationEvidenceRow,
} from '@daoyuan/publication/server/publication-evidence';
import { reviewDecisionEvidenceSubquery } from '@daoyuan/review/decision-evidence';
import { and, eq, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  authoringReadIntegrityFailure as integrityFailure,
  authoringReleaseDescriptor as releaseDescriptor,
  canMutateAuthoringPackage as canMutatePackage,
  loadAuthoringDraftContext as loadDraftContext,
  loadAuthoringDraftProjection as loadDraftProjection,
  requireAuthoringDraftProjectionValue as requireProjection,
  type AuthoringDraftContextRow as DraftContextRow,
  type LoadedAuthoringDraftContext as LoadedDraftContext,
} from './draft-read-context';
import {
  latestAuthoringValidationSubquery as latestValidationSubquery,
  projectAuthoringPublication as projectPublication,
} from './publication-read-evidence';
import { projectAuthorPublicationStage } from './publication-projection';
import { decodeAuthoringRejection } from './rejection-read-evidence';
import {
  projectAuthoringAssets as readAssets,
  projectAuthoringEditorBasic as readEditorBasic,
  projectAuthoringEditorRelations as readEditorRelations,
  projectAuthoringEntry as readEntry,
  projectAuthoringEntryList as readEntryList,
  projectAuthoringReadme as readReadme,
  projectAuthoringOpeningPresets as readOpeningPresets,
  projectAuthoringStyle as readStyle,
  projectAuthoringStyleList as readStyleList,
} from './section-read-query';
import {
  WorkshopAuthoringReadModelError,
  type WorkshopAuthoringEditorPageBundle,
  type WorkshopAuthoringEditorPageRequest,
  type WorkshopAuthoringEditorPageSection,
} from './read-model';

type EditorEvidenceRow = Readonly<{
  validationRunId: string | null;
  validationSnapshotId: string | null;
  validationRevision: number | null;
  validationRulesetVersion: string | null;
  validationSnapshotHash: string | null;
  validationStatus: 'queued' | 'running' | 'completed' | 'failed' | null;
  validationReportEnvelope: unknown;
  validationReportHash: string | null;
  validationErrorCount: number | null;
  validationWarningCount: number | null;
  validationInfoCount: number | null;
  validationCreatedAt: Date | null;
  validationStartedAt: Date | null;
  validationCompletedAt: Date | null;
  persistedSnapshotHash: string | null;
  persistedSnapshotPayloadBytes: number | null;
  persistedSnapshotPackageRecordId: string | null;
  persistedSnapshotWorkItemId: string | null;
  persistedSnapshotDraftId: string | null;
  persistedSnapshotRevision: number | null;
  persistedSnapshotSourceDraftHash: string | null;
  decisionId: string | null;
  decisionOutcome: 'approved' | 'rejected' | null;
  decisionDetailsEnvelope: unknown;
  decisionDetailsHash: string | null;
  decidedAt: Date | null;
  revisedSubmissionId: string | null;
  revisedDecisionId: string | null;
  revisedDecisionOutcome: 'approved' | 'rejected' | null;
  revisedDecisionDetailsEnvelope: unknown;
  revisedDecisionDetailsHash: string | null;
  revisedDecidedAt: Date | null;
  /** The work item holding the package's unpublished quota allocation, if any. */
  allocationWorkItemId: string | null;
  /** How many assets a frozen Draft's sealed Submission retained; null while editable. */
  submittedAssetCount: number | null;
}> & PublicationEvidenceRow & ValidationSnapshotIdentityRow;

type EditorContextRow = DraftContextRow & EditorEvidenceRow;

type LoadedEditorContext = Readonly<{
  actor: WorkshopActor;
  row: EditorContextRow;
  /** The rejection the lineage check already decoded for a rejected workflow. */
  rejection: AuthoringRejection | undefined;
  validation: Readonly<{
    model: WorkshopAuthoringValidationReadModelV1;
    report: ValidationExecutionReportDataV1 | null;
  }> | null;
}>;

type CurrentValidationIdentity = Readonly<{
  rulesetVersion: string;
  catalogHash: string;
}>;

function decodeValidation(
  row: EditorContextRow,
  current: CurrentValidationIdentity | null,
  includeFindings: boolean,
): LoadedEditorContext['validation'] {
  if (row.validationRunId === null) return null;
  const purpose = row.workflowStatus === 'draft' ? 'draft_gate' : 'submission_evidence';
  if (purpose === 'draft_gate' && !current) {
    return integrityFailure('Current Workshop validation identity is missing');
  }
  if (
    !row.validationSnapshotId
    || row.validationRevision === null
    || !row.validationRulesetVersion
    || !row.validationSnapshotHash
    || !row.validationStatus
    || !row.validationCreatedAt
    || !row.persistedSnapshotHash
    || row.persistedSnapshotPayloadBytes === null
    || !row.persistedSnapshotPackageRecordId
    || !row.persistedSnapshotWorkItemId
    || !row.persistedSnapshotDraftId
    || row.persistedSnapshotRevision === null
    || !row.persistedSnapshotSourceDraftHash
  ) {
    return integrityFailure('Workshop validation identity is incomplete');
  }

  let snapshot: ValidationSnapshotIdentity;
  try {
    snapshot = decodeValidationSnapshotIdentity(row);
    assertValidationSnapshotIdentityMatchesRow(snapshot, {
      packageRecordId: row.persistedSnapshotPackageRecordId,
      workItemId: row.persistedSnapshotWorkItemId,
      draftId: row.persistedSnapshotDraftId,
      revision: row.persistedSnapshotRevision,
      sourceDraftHash: row.persistedSnapshotSourceDraftHash,
    });
  } catch (cause) {
    return integrityFailure('Workshop validation snapshot is not current-readable', { cause });
  }

  if (
    row.persistedSnapshotHash !== row.validationSnapshotHash
    || row.persistedSnapshotPackageRecordId !== row.packageRecordId
    || row.persistedSnapshotWorkItemId !== row.workItemId
    || row.persistedSnapshotDraftId !== row.draftId
    || row.persistedSnapshotRevision !== row.validationRevision
    || snapshot.packageId !== row.packageId
    || snapshot.packageType !== row.packageType
    || row.validationRevision > row.revision
    || (
      row.validationRevision === row.revision
      && row.persistedSnapshotSourceDraftHash !== row.contentHash
    )
    || (snapshot.baseRelease?.releaseId ?? null) !== row.baseReleaseId
    || (snapshot.baseRelease?.version ?? null) !== row.baseReleaseVersion
  ) {
    return integrityFailure('Workshop validation snapshot does not match its relational lineage');
  }

  const staleReasons: Array<
    'revision_changed' | 'ruleset_changed' | 'catalog_changed' | 'workflow_not_editable'
  > = [];
  if (purpose === 'draft_gate') {
    if (!current) return integrityFailure('Current Workshop validation identity is missing');
    if (row.validationRevision !== row.revision) staleReasons.push('revision_changed');
    if (row.validationRulesetVersion !== current.rulesetVersion) {
      staleReasons.push('ruleset_changed');
    }
    if (snapshot.catalogHash !== current.catalogHash) staleReasons.push('catalog_changed');
    if (row.deletedAt !== null) staleReasons.push('workflow_not_editable');
  }
  const isStale = staleReasons.length > 0;
  const identity = {
    purpose,
    validationRunId: row.validationRunId,
    revision: row.validationRevision,
    rulesetVersion: row.validationRulesetVersion,
    matchesDraftRevision: row.validationRevision === row.revision,
    staleReasons,
    isStale,
    queuedAt: row.validationCreatedAt.toISOString(),
  } as const;

  if (purpose === 'submission_evidence' && row.validationStatus !== 'completed') {
    return integrityFailure('Workshop submission is not bound to a completed validation report');
  }

  if (row.validationStatus === 'queued') {
    if (row.validationReportEnvelope !== null || row.validationStartedAt !== null) {
      return integrityFailure('Queued Workshop validation carries terminal data');
    }
    return { model: { ...identity, status: 'queued', canSubmit: false }, report: null };
  }
  if (row.validationStatus === 'running') {
    if (
      !row.validationStartedAt
      || row.validationReportEnvelope !== null
      || row.validationCompletedAt !== null
    ) {
      return integrityFailure('Running Workshop validation carries terminal data');
    }
    return {
      model: {
        ...identity,
        status: 'running',
        startedAt: row.validationStartedAt.toISOString(),
        canSubmit: false,
      },
      report: null,
    };
  }
  if (
    row.validationReportEnvelope === null
    || !row.validationReportHash
    || !row.validationCompletedAt
  ) {
    return integrityFailure('Terminal Workshop validation report is incomplete');
  }

  let report: ValidationExecutionReportMetadata;
  let fullReport: ValidationExecutionReportDataV1 | null = null;
  try {
    if (includeFindings) {
      fullReport = decodeValidationExecutionReport(row.validationReportEnvelope, row.validationReportHash).envelope.data;
      report = fullReport;
    } else {
      report = decodeValidationExecutionReportMetadata(row.validationReportEnvelope);
    }
  } catch (error) {
    if (error instanceof WorkshopAuthoringReadModelError) throw error;
    return integrityFailure('Workshop validation report is not current-readable', { cause: error });
  }
  if (
    report.status !== row.validationStatus
    || report.validationRunId !== row.validationRunId
    || report.snapshotId !== row.validationSnapshotId
    || report.draftId !== row.draftId
    || report.revision !== row.validationRevision
    || report.snapshotHash !== row.validationSnapshotHash
    || report.rulesetVersion !== row.validationRulesetVersion
    || report.sourceDraftHash !== row.persistedSnapshotSourceDraftHash
    || report.catalogHash !== snapshot.catalogHash
  ) {
    return integrityFailure('Workshop validation report does not match its run lineage');
  }

  if (report.status === 'failed') {
    const workflowStartFailed = report.failure.code === 'workflow_start_failed';
    if (workflowStartFailed === (row.validationStartedAt !== null)) {
      return integrityFailure(
        'Workshop validation failure start time does not match its failure class',
      );
    }
    return {
      model: {
        ...identity,
        status: 'failed',
        startedAt: row.validationStartedAt?.toISOString() ?? null,
        failedAt: row.validationCompletedAt.toISOString(),
        failure: report.failure,
        canSubmit: false,
      },
      report: fullReport,
    };
  }
  if (
    !row.validationStartedAt
    ||
    row.validationErrorCount !== report.summary.errorCount
    || row.validationWarningCount !== report.summary.warningCount
    || row.validationInfoCount !== report.summary.infoCount
  ) {
    return integrityFailure('Workshop validation finding counts do not match the report');
  }
  if (purpose === 'submission_evidence' && report.summary.gate !== 'passed') {
    return integrityFailure('Workshop submission is not bound to a passing validation report');
  }
  return {
    model: {
      ...identity,
      status: 'completed',
      startedAt: row.validationStartedAt.toISOString(),
      completedAt: row.validationCompletedAt.toISOString(),
      summary: report.summary,
      canSubmit: purpose === 'draft_gate' && report.summary.gate === 'passed' && !isStale,
    },
    report: fullReport,
  };
}

type AuthoringRejection = ReturnType<typeof projectRejection>;

// The editor response carries only the rejection text.
function decodeRejection(
  evidence: Parameters<typeof decodeAuthoringRejection>[0],
) {
  const { reason, feedback } = decodeAuthoringRejection(evidence);
  return { reason, feedback };
}

function projectRejection(row: EditorContextRow) {
  if (row.revisedFromSubmissionId) {
    if (row.revisedSubmissionId !== row.revisedFromSubmissionId) {
      return integrityFailure('Workshop revision source submission is missing');
    }
    return decodeRejection({
      submissionId: row.revisedSubmissionId,
      decisionId: row.revisedDecisionId,
      outcome: row.revisedDecisionOutcome,
      detailsEnvelope: row.revisedDecisionDetailsEnvelope,
      detailsHash: row.revisedDecisionDetailsHash,
      decidedAt: row.revisedDecidedAt,
    });
  }
  if (row.decisionId === null && row.decisionOutcome === null) return null;
  if (row.decisionOutcome !== 'rejected') return null;
  return decodeRejection({
    submissionId: row.submissionId,
    decisionId: row.decisionId,
    outcome: row.decisionOutcome,
    detailsEnvelope: row.decisionDetailsEnvelope,
    detailsHash: row.decisionDetailsHash,
    decidedAt: row.decidedAt,
  });
}

function assertApprovedDecision(row: EditorContextRow): void {
  if (
    !row.submissionId
    || !row.decisionId
    || row.decisionOutcome !== 'approved'
    || row.decisionDetailsEnvelope === null
    || !row.decisionDetailsHash
    || !row.decidedAt
  ) {
    return integrityFailure('Approved Workshop decision lineage is incomplete');
  }
  try {
    if (
      sha256CanonicalJson(row.decisionDetailsEnvelope).sha256
      !== row.decisionDetailsHash
      || reviewDecisionDetailsCodec.decode(row.decisionDetailsEnvelope).data.outcome
        !== 'approved'
    ) {
      return integrityFailure('Approved Workshop decision details do not match');
    }
  } catch (error) {
    if (error instanceof WorkshopAuthoringReadModelError) throw error;
    return integrityFailure('Approved Workshop decision is not current-readable', { cause: error });
  }
}

/** Returns the rejection it decodes for a rejected workflow, so reads decode it once. */
function assertEditorLineageByStatus(row: EditorContextRow): AuthoringRejection | undefined {
  const hasSubmission = row.submissionId !== null;
  const hasDecision = row.decisionId !== null || row.decisionOutcome !== null;
  const hasPublication = row.releasePublicationId !== null;

  if (row.workflowStatus === 'draft') {
    if (hasSubmission || hasDecision || hasPublication) {
      return integrityFailure('Editable Workshop workflow carries terminal evidence', {
        releasePublicationId: row.releasePublicationId ?? undefined,
      });
    }
    return;
  }
  if (!hasSubmission) {
    return integrityFailure('Non-draft Workshop workflow has no submission', {
      releasePublicationId: row.releasePublicationId ?? undefined,
    });
  }
  if (row.workflowStatus === 'awaiting_review') {
    if (hasDecision || hasPublication) {
      return integrityFailure('Pending Workshop review carries a decision', {
        releasePublicationId: row.releasePublicationId ?? undefined,
      });
    }
    return;
  }
  if (row.workflowStatus === 'rejected') {
    if (row.decisionOutcome !== 'rejected' || hasPublication) {
      return integrityFailure('Rejected Workshop workflow lineage is inconsistent', {
        releasePublicationId: row.releasePublicationId ?? undefined,
      });
    }
    return projectRejection(row);
  }

  assertApprovedDecision(row);
  const publication = projectPublication(row);
  if (!hasPublication || !publication) {
    return integrityFailure('Approved Workshop publication state is inconsistent', {
      releasePublicationId: row.releasePublicationId ?? undefined,
    });
  }
  try {
    projectAuthorPublicationStage(row.workflowStatus, publication.status);
  } catch (cause) {
    return integrityFailure('Approved Workshop publication state is inconsistent', {
      cause, releasePublicationId: publication.releasePublicationId,
    });
  }
}

const loadEditorEvidence = Effect.fn('editor.load-editor-evidence')(function* (
  transaction: WorkshopDatabaseTransaction,
  context: LoadedDraftContext,
  includeFindings: boolean,
): Effect.fn.Return<EditorEvidenceRow, unknown> {
  const revisedSubmission = alias(workshopSubmissionLineage, 'authoring_revised_submission');
  const decision = reviewDecisionEvidenceSubquery(transaction, 'authoring_review_decision');
  const revisedDecision = reviewDecisionEvidenceSubquery(transaction, 'authoring_revised_decision');
  const latestValidation = latestValidationSubquery(transaction);
  const snapshot = validationSnapshotEvidenceSubquery(transaction);
  const publication = releasePublicationEvidenceSubquery(transaction);
  const latestAttempt = latestPublicationAttemptSubquery(transaction);

  const [row] = yield* awaitPort(transaction.select({
    validationRunId: latestValidation.validationRunId,
    validationSnapshotId: latestValidation.snapshotId,
    validationRevision: latestValidation.revision,
    validationRulesetVersion: latestValidation.rulesetVersion,
    validationSnapshotHash: latestValidation.snapshotHash,
    validationStatus: latestValidation.status,
    validationReportEnvelope: includeFindings
      ? latestValidation.reportEnvelope
      : validationExecutionReportMetadataProjection(sql`${latestValidation.reportEnvelope}`),
    validationReportHash: latestValidation.reportHash,
    validationErrorCount: latestValidation.errorCount,
    validationWarningCount: latestValidation.warningCount,
    validationInfoCount: latestValidation.infoCount,
    validationCreatedAt: latestValidation.createdAt,
    validationStartedAt: latestValidation.startedAt,
    validationCompletedAt: latestValidation.completedAt,
    ...validationSnapshotEvidenceIdentitySelection(snapshot),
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
    context.row.submissionValidationRunId
      ? eq(latestValidation.validationRunId, context.row.submissionValidationRunId)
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
    eq(workshopAuthoringDrafts.draftId, context.row.draftId),
    eq(workshopPackageVersionWorkflows.workItemId, context.row.workItemId),
  )).limit(1));

  if (!row) return integrityFailure('Workshop editor evidence source is missing');
  return row as EditorEvidenceRow;
});

const loadEditorContext = Effect.fn('editor.load-editor-context')(function* (
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
  validationCatalog: WorkshopValidationCatalogPort<WorkshopDatabaseTransaction>,
  includeFindings: boolean = false,
): Effect.fn.Return<LoadedEditorContext | null, unknown> {
  const context = yield* loadDraftContext(transaction, actor, draftId);
  if (!context) return null;
  const evidence = yield* loadEditorEvidence(transaction, context, includeFindings);
  const row: EditorContextRow = { ...context.row, ...evidence };
  const rejection = assertEditorLineageByStatus(row);
  if (
    row.submissionId !== null
    && (
      row.validationRunId !== row.submissionValidationRunId
      || row.validationSnapshotId !== row.submissionSnapshotId
      || row.validationRevision !== row.submissionRevision
      || row.validationSnapshotHash !== row.submissionSnapshotHash
      || row.validationRulesetVersion !== row.submissionRulesetVersion
      || row.validationReportHash !== row.submissionReportHash
      || row.submissionDraftId !== row.draftId
      || row.submissionRevision !== row.revision
    )
  ) {
    return integrityFailure('Workshop submission validation evidence does not match its bound run');
  }
  const currentValidation = row.workflowStatus === 'draft' && row.validationRunId
    ? {
        rulesetVersion: ACTIVE_WORKSHOP_VALIDATION_RULESET_VERSION,
        catalogHash: (yield* awaitPort(validationCatalog.readCurrent(transaction))).catalogHash,
      }
    : null;
  return {
    ...context,
    row,
    rejection,
    validation: decodeValidation(row, currentValidation, includeFindings),
  };
});

function canEditDraft(context: LoadedDraftContext): boolean {
  const { actor, row } = context;
  return row.deletedAt === null
    && row.workflowStatus === 'draft'
    && row.frozenAt === null
    && canMutatePackage(actor, row.packageType);
}

function editorPermissions(context: LoadedEditorContext) {
  const { actor, row } = context;
  const removed = row.deletedAt !== null;
  const canMutate = canMutatePackage(actor, row.packageType);
  const editable = canEditDraft(context);
  // With no active work, a retained allocation belongs to rejected work that
  // persistence lets only "revise rejected submission" take over.
  const packageIdle = row.activeWorkItemId === null;
  return {
    canEdit: editable,
    canValidate: editable,
    canSubmit: editable && hasWorkshopCapability(
      actor,
      row.packageType === 'dlc' ? 'manage_dlc' : 'submit_owned_mod',
    ),
    canDeletePackage: canMutate && !removed && row.firstPublishedAt === null
      && (row.packageType === 'dlc' || row.ownerProfileId === actor.profileId),
    canCreateRejectedRevision: !removed
      && canMutate
      && row.workflowStatus === 'rejected'
      && packageIdle
      && row.allocationWorkItemId === row.workItemId,
    canCreateNextVersion: !removed
      && canMutate
      && row.latestReleaseId !== null
      && packageIdle
      && row.allocationWorkItemId === null,
    canViewPrivateAssets: true,
  };
}

function submissionDescriptor(row: EditorContextRow) {
  if (row.submissionId === null) return null;
  if (!row.submissionVersion || !row.submittedAt) {
    return integrityFailure('Workshop submission descriptor is incomplete');
  }
  return {
    submissionId: row.submissionId,
    version: row.submissionVersion,
    submittedAt: row.submittedAt.toISOString(),
  };
}

const readEditorShell = Effect.fn('editor.read-editor-shell')(function* (
  transaction: WorkshopDatabaseTransaction,
  context: LoadedEditorContext,
) {
  const { row } = context;
  if (!row.packageId) return integrityFailure('Workshop package ID is missing');
  const content = yield* loadDraftProjection(transaction, context, { summary: true });
  const summary = requireProjection(content.summary);
  const stage = row.workflowStatus === 'approved' || row.workflowStatus === 'published'
    ? projectAuthorPublicationStage(
        row.workflowStatus,
        projectPublication(row)?.status
          ?? integrityFailure('Approved Workshop editor has no publication'),
      )
    : row.workflowStatus;
  return workshopAuthoringEditorReadModelSchemaV1.parse({
    package: {
      packageRecordId: row.packageRecordId,
      packageId: row.packageId,
      packageType: row.packageType,
      slug: row.slug,
      removedAt: row.deletedAt?.toISOString() ?? null,
    },
    stage,
    draft: {
      draftId: row.draftId,
      revision: row.revision,
      displayName: summary.displayName,
      frozen: row.frozenAt !== null,
      updatedAt: row.draftUpdatedAt.toISOString(),
    },
    contentSummary: {
      dependencyCount: summary.dependencyCount,
      conflictCount: summary.conflictCount,
      entryCount: summary.entryCount,
      assetCount: row.frozenAt === null
        ? summary.assetCount
        : row.submittedAssetCount ?? integrityFailure('Workshop Submission assets are missing'),
      styleCount: summary.styleCount,
      hasReadme: summary.hasReadme,
    },
    baseRelease: releaseDescriptor(
      row.baseReleaseId,
      row.baseReleaseVersion,
      row.baseReleasePublishedAt,
    ),
    latestRelease: releaseDescriptor(
      row.latestReleaseId,
      row.latestReleaseVersion,
      row.latestReleasePublishedAt,
    ),
    validation: context.validation?.model ?? null,
    submission: submissionDescriptor(row),
    rejection: context.rejection ?? projectRejection(row),
    publication: projectPublication(row),
    permissions: editorPermissions(context),
  });
});

/** The platform binds the trusted validation catalog over its database cache namespace. */
export type AuthoringEditorQueryOptions = Readonly<{
  validationCatalog: WorkshopValidationCatalogPort<WorkshopDatabaseTransaction>;
}>;

export function readAuthoringEditorShell(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
  options: AuthoringEditorQueryOptions,
) {
  return runPromise(Effect.gen(function* () {
    const context = yield* loadEditorContext(
      transaction,
      actor,
      draftId,
      options.validationCatalog,
    );
    return context ? (yield* readEditorShell(transaction, context)) : null;
  }));
}

function editorPageSelection(
  request: Exclude<WorkshopAuthoringEditorPageRequest, { section: 'shell' }>,
  authoringMode: WorkshopAuthoringMode,
): AuthoringDraftReadSelection {
  switch (request.section) {
    case 'basic':
      return {
        fixed: ['basic', 'assets'],
        ...(authoringMode === 'single_character' ? { entryId: null } : {}),
      };
    case 'relations':
      return { fixed: ['relations'] };
    case 'entries':
      return { fixed: ['assets'], entryList: true, entryId: request.entryId ?? null };
    case 'readme':
      return { fixed: ['readme', 'assets'] };
    case 'assets':
      return { fixed: ['assets'], styleList: true, stylePath: request.path ?? null };
    case 'opening-presets':
      return { fixed: ['basic', 'opening_presets'] };
  }
}

export function readAuthoringEditorPageBundle<Section extends WorkshopAuthoringEditorPageSection>(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
  request: WorkshopAuthoringEditorPageRequest<Section>,
  options: AuthoringEditorQueryOptions,
): Promise<WorkshopAuthoringEditorPageBundle<Section> | null>;
export function readAuthoringEditorPageBundle(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
  request: WorkshopAuthoringEditorPageRequest,
  options: AuthoringEditorQueryOptions,
): Promise<WorkshopAuthoringEditorPageBundle | null> {
  return runPromise(Effect.gen(function* () {
    if (request.section === 'shell') {
      const context = yield* loadEditorContext(transaction, actor, draftId, options.validationCatalog);
      return context ? {
        section: request.section,
        authoringMode: context.row.authoringMode,
        canManageRelations: hasWorkshopCapability(actor, 'edit_any_mod'),
        editor: (yield* readEditorShell(transaction, context)),
      } : null;
    }
    const context = yield* loadDraftContext(transaction, actor, draftId);
    if (!context) return null;
    const content = yield* loadDraftProjection(
      transaction,
      context,
      editorPageSelection(request, context.row.authoringMode),
    );
    const shownSection = authoringModeSection(
      context.row.authoringMode,
      request.section,
      hasWorkshopCapability(actor, 'edit_any_mod'),
    );
    const common = {
      authoringMode: context.row.authoringMode,
      packageId: context.row.packageId ?? integrityFailure('Workshop package ID is missing'),
      editable: canEditDraft(context),
      redirectSection: shownSection === request.section ? null : shownSection,
    };
    switch (request.section) {
      case 'basic':
        return {
          ...common,
          section: 'basic',
          basic: readEditorBasic(context, requireProjection(content.basic)),
          entry: context.row.authoringMode === 'single_character'
            ? readEntry(context, requireProjection(content.entry))
            : null,
          assets: (yield* readAssets(transaction, context, requireProjection(content.assets))),
        };
      case 'relations':
        return {
          ...common,
          section: 'relations',
          relations: readEditorRelations(context, requireProjection(content.relations)),
        };
      case 'entries':
        return {
          ...common,
          section: 'entries',
          entryList: readEntryList(context, requireProjection(content.entryList)),
          selectedEntry: readEntry(context, requireProjection(content.entry)),
          assets: (yield* readAssets(transaction, context, requireProjection(content.assets))),
        };
      case 'readme':
        return {
          ...common,
          section: 'readme',
          readme: readReadme(context, requireProjection(content.readme)),
          assets: (yield* readAssets(transaction, context, requireProjection(content.assets))),
        };
      case 'assets':
        return {
          ...common,
          section: 'assets',
          styleList: readStyleList(context, requireProjection(content.styleList)),
          selectedStyle: readStyle(context, requireProjection(content.style)),
          assets: (yield* readAssets(transaction, context, requireProjection(content.assets))),
        };
      case 'opening-presets':
        return {
          ...common,
          section: 'opening-presets',
          basic: readEditorBasic(context, requireProjection(content.basic)),
          openingPresets: readOpeningPresets(context, requireProjection(content.openingPresets)),
        };
    }
  }));
}

export function readAuthoringValidationFindings(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  address: Readonly<{ draftId: string; offset: number }>,
  options: AuthoringEditorQueryOptions,
) {
  return runPromise(Effect.gen(function* () {
    if (!Number.isSafeInteger(address.offset) || address.offset < 0) return null;
    const context = yield* loadEditorContext(
      transaction,
      actor,
      address.draftId,
      options.validationCatalog,
      true,
    );
    if (!context) return null;
    const report = context.validation?.report;
    if (!report || report.status !== 'completed') return null;
    const findings = report.findings.slice(
      address.offset,
      address.offset + WORKSHOP_EDITOR_VALIDATION_FINDINGS_PAGE_SIZE,
    );
    const nextOffset = address.offset + findings.length < report.findings.length
      ? address.offset + findings.length
      : null;
    return workshopAuthoringValidationFindingsPageSchemaV1.parse({
      validationRunId: report.validationRunId,
      findings,
      total: report.findings.length,
      nextOffset,
    });
  }));
}
