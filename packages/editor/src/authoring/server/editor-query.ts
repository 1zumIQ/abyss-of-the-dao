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
import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import { hasWorkshopCapability, type WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import {
  assertValidationSnapshotIdentityMatchesRow,
  decodeValidationExecutionReport,
  decodeValidationExecutionReportMetadata,
  decodeValidationSnapshotIdentity,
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
  workshopValidationRunLineage,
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
import * as Result from 'effect/Result';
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
  projectEditorRejection,
  verifyEditorLineage,
  type VerifiedEditorLineage,
} from './editor-lineage';
import { latestAuthoringValidationSubquery as latestValidationSubquery } from './publication-read-evidence';
import {
  projectAuthoringAssets as readAssets,
  projectAuthoringEditorBasic as readEditorBasic,
  projectAuthoringEditorRelations as readEditorRelations,
  projectAuthoringEntry as readEntry,
  type DraftEntryResolver,
  projectAuthoringEntryList as readEntryList,
  projectAuthoringReadme as readReadme,
  projectAuthoringOpeningPresets as readOpeningPresets,
  projectAuthoringStyle as readStyle,
  projectAuthoringStyleList as readStyleList,
} from './section-read-query';
import type {
  VerifiedValidationFindings,
  VerifiedValidationReportCache,
} from './verified-validation-reports';
import type {
  WorkshopAuthoringEditorPageRedirect,
  WorkshopAuthoringEditorPageRequest,
  WorkshopAuthoringEditorPageResult,
  WorkshopAuthoringEditorPageSection,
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

type EditorEvidenceContext = Readonly<{
  actor: WorkshopActor;
  row: EditorContextRow;
  lineage: VerifiedEditorLineage;
}>;

type VerifiedValidation = Readonly<{
  model: WorkshopAuthoringValidationReadModelV1;
  /** The catalog the run's snapshot names, which its report must match. */
  catalogHash: string;
}> | null;

type LoadedEditorContext = EditorEvidenceContext & Readonly<{ validation: VerifiedValidation }>;

type CurrentValidationIdentity = Readonly<{
  rulesetVersion: string;
  catalogHash: string;
}>;

function reportLineageMatchesRun(
  report: ValidationExecutionReportMetadata,
  row: EditorContextRow,
  catalogHash: string,
): boolean {
  return report.status === row.validationStatus
    && report.validationRunId === row.validationRunId
    && report.snapshotId === row.validationSnapshotId
    && report.draftId === row.draftId
    && report.revision === row.validationRevision
    && report.snapshotHash === row.validationSnapshotHash
    && report.rulesetVersion === row.validationRulesetVersion
    && report.sourceDraftHash === row.persistedSnapshotSourceDraftHash
    && report.catalogHash === catalogHash;
}

function decodeValidation(
  row: EditorContextRow,
  current: CurrentValidationIdentity | null,
): VerifiedValidation {
  if (row.validationRunId === null) return null;
  const purpose = row.workflowStatus === 'draft' ? 'draft_gate' : 'submission_evidence';
  // A draft gate compares against the current ruleset and catalog.
  const gate = purpose === 'draft_gate'
    ? current ?? integrityFailure('Current Workshop validation identity is missing')
    : null;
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
  if (gate) {
    if (row.validationRevision !== row.revision) staleReasons.push('revision_changed');
    if (row.validationRulesetVersion !== gate.rulesetVersion) {
      staleReasons.push('ruleset_changed');
    }
    if (snapshot.catalogHash !== gate.catalogHash) staleReasons.push('catalog_changed');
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
  const { catalogHash } = snapshot;

  if (purpose === 'submission_evidence' && row.validationStatus !== 'completed') {
    return integrityFailure('Workshop submission is not bound to a completed validation report');
  }

  if (row.validationStatus === 'queued') {
    if (row.validationReportEnvelope !== null || row.validationStartedAt !== null) {
      return integrityFailure('Queued Workshop validation carries terminal data');
    }
    return { model: { ...identity, status: 'queued', canSubmit: false }, catalogHash };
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
      catalogHash,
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
  try {
    report = decodeValidationExecutionReportMetadata(row.validationReportEnvelope);
  } catch (error) {
    return integrityFailure('Workshop validation report is not current-readable', { cause: error });
  }
  if (!reportLineageMatchesRun(report, row, catalogHash)) {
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
      catalogHash,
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
    catalogHash,
  };
}

const loadEditorEvidence = Effect.fn('editor.load-editor-evidence')(function* (
  transaction: WorkshopDatabaseTransaction,
  context: LoadedDraftContext,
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

const loadEditorEvidenceContext = Effect.fn('editor.load-editor-evidence-context')(function* (
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
): Effect.fn.Return<EditorEvidenceContext | null, unknown> {
  const context = yield* loadDraftContext(transaction, actor, draftId);
  if (!context) return null;
  const evidence = yield* loadEditorEvidence(transaction, context);
  const row: EditorContextRow = { ...context.row, ...evidence };
  const lineage = verifyEditorLineage(row);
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
  return { ...context, row, lineage };
});

const loadValidation = Effect.fn('editor.load-validation')(function* (
  transaction: WorkshopDatabaseTransaction,
  row: EditorContextRow,
  validationCatalog: WorkshopValidationCatalogPort<WorkshopDatabaseTransaction>,
): Effect.fn.Return<VerifiedValidation, unknown> {
  const currentValidation = row.workflowStatus === 'draft' && row.validationRunId
    ? {
        rulesetVersion: ACTIVE_WORKSHOP_VALIDATION_RULESET_VERSION,
        catalogHash: (yield* awaitPort(validationCatalog.readCurrent(transaction))).catalogHash,
      }
    : null;
  return decodeValidation(row, currentValidation);
});

const loadEditorContext = Effect.fn('editor.load-editor-context')(function* (
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
  validationCatalog: WorkshopValidationCatalogPort<WorkshopDatabaseTransaction>,
): Effect.fn.Return<LoadedEditorContext | null, unknown> {
  const context = yield* loadEditorEvidenceContext(transaction, actor, draftId);
  if (!context) return null;
  return { ...context, validation: yield* loadValidation(transaction, context.row, validationCatalog) };
});

function canEditDraft(context: LoadedDraftContext): boolean {
  const { actor, row } = context;
  return row.deletedAt === null
    && row.workflowStatus === 'draft'
    && row.frozenAt === null
    && canMutatePackage(actor, row.packageType);
}

function editorPermissions(context: EditorEvidenceContext) {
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
  context: EditorEvidenceContext,
  options: AuthoringEditorQueryOptions,
) {
  const { row, lineage } = context;
  if (!row.packageId) return integrityFailure('Workshop package ID is missing');
  const content = yield* loadDraftProjection(transaction, context, { summary: true });
  const summary = requireProjection(content.summary);
  // Content stays readable while validation evidence cannot be verified, and
  // nothing is submitted on its strength. A failed statement aborts the
  // transaction, though, so the shell fails unless the transaction still answers.
  const validation = yield* loadValidation(transaction, row, options.validationCatalog).pipe(
    Effect.catchDefect(Effect.fail),
    Effect.result,
  );
  if (Result.isFailure(validation)) {
    yield* awaitPort(transaction.execute(sql`select 1`)).pipe(
      Effect.catchDefect(Effect.fail),
      // oxlint-disable-next-line daoyuan-errors/map-error-keeps-cause -- the probe fails because the validation read aborted the transaction, and that failure is the one raised.
      Effect.mapError(() => validation.failure),
    );
    options.reportValidationUnavailable?.(validation.failure);
  }
  return workshopAuthoringEditorReadModelSchemaV1.parse({
    package: {
      packageRecordId: row.packageRecordId,
      packageId: row.packageId,
      packageType: row.packageType,
      slug: row.slug,
      removedAt: row.deletedAt?.toISOString() ?? null,
    },
    stage: lineage.stage,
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
    validation: Result.isSuccess(validation) ? validation.success?.model ?? null : null,
    validationUnavailable: Result.isFailure(validation),
    submission: submissionDescriptor(row),
    rejection: lineage.rejection ?? projectEditorRejection(row),
    publication: lineage.publication,
    permissions: editorPermissions(context),
  });
});

/**
 * The platform binds the trusted validation catalog over its database cache
 * namespace. Findings reads reuse reports in `verifiedReports` when given,
 * and otherwise verify the complete report on every read.
 */
export type AuthoringEditorQueryOptions = Readonly<{
  entryContent?: DraftEntryResolver;
  validationCatalog: WorkshopValidationCatalogPort<WorkshopDatabaseTransaction>;
  verifiedReports?: VerifiedValidationReportCache;
  /**
   * Receives the failure behind a shell whose validation evidence could not be
   * read or verified, which the shell then reports as unavailable.
   */
  reportValidationUnavailable?: (error: unknown) => void;
}>;

export function readAuthoringEditorShell(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
  options: AuthoringEditorQueryOptions,
) {
  return runPromise(Effect.gen(function* () {
    const context = yield* loadEditorEvidenceContext(transaction, actor, draftId);
    return context ? (yield* readEditorShell(transaction, context, options)) : null;
  }));
}

function isCoverAsset(asset: Readonly<{ path: string }>): boolean {
  return asset.path === WORKSHOP_DYMOD_COVER_ASSET_PATH;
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
): Promise<WorkshopAuthoringEditorPageResult<Section> | null>;
export function readAuthoringEditorPageBundle(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
  request: WorkshopAuthoringEditorPageRequest,
  options: AuthoringEditorQueryOptions,
): Promise<WorkshopAuthoringEditorPageResult | null> {
  return runPromise(Effect.gen(function* () {
    if (request.section === 'shell') {
      const context = yield* loadEditorEvidenceContext(transaction, actor, draftId);
      return context ? {
        section: request.section,
        authoringMode: context.row.authoringMode,
        canManageRelations: hasWorkshopCapability(actor, 'edit_any_mod'),
        editor: (yield* readEditorShell(transaction, context, options)),
      } : null;
    }
    const context = yield* loadDraftContext(transaction, actor, draftId);
    if (!context) return null;
    const shownSection = authoringModeSection(
      context.row.authoringMode,
      request.section,
      hasWorkshopCapability(actor, 'edit_any_mod'),
    );
    // A section the authoring mode hides redirects before its content is read.
    if (shownSection !== request.section) {
      const redirect: WorkshopAuthoringEditorPageRedirect = {
        section: request.section,
        authoringMode: context.row.authoringMode,
        redirectSection: shownSection,
      };
      return redirect;
    }
    const content = yield* loadDraftProjection(
      transaction,
      context,
      editorPageSelection(request, context.row.authoringMode),
    );
    const common = {
      authoringMode: context.row.authoringMode,
      packageId: context.row.packageId ?? integrityFailure('Workshop package ID is missing'),
      editable: canEditDraft(context),
      redirectSection: null,
    };
    switch (request.section) {
      case 'basic': {
        const singleCharacter = context.row.authoringMode === 'single_character';
        const assets = requireProjection(content.assets);
        return {
          ...common,
          section: 'basic',
          basic: readEditorBasic(context, requireProjection(content.basic)),
          entry: singleCharacter ? readEntry(context, requireProjection(content.entry), options.entryContent) : null,
          // Read-only full-mode Basic information shows only the cover.
          assets: (yield* readAssets(
            transaction,
            context,
            assets,
            singleCharacter || common.editable ? undefined : isCoverAsset,
          )),
        };
      }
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
          selectedEntry: readEntry(context, requireProjection(content.entry), options.entryContent),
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

/**
 * The completed report's findings, verified against the run's report hash.
 * The caller has already checked access and the report's lineage metadata.
 */
const readVerifiedFindings = Effect.fn('editor.read-verified-findings')(function* (
  transaction: WorkshopDatabaseTransaction,
  row: EditorContextRow,
  catalogHash: string,
  verifiedReports: VerifiedValidationReportCache | undefined,
): Effect.fn.Return<VerifiedValidationFindings, unknown> {
  if (!row.validationRunId || !row.validationReportHash) {
    return integrityFailure('Terminal Workshop validation report is incomplete');
  }
  const identity = { validationRunId: row.validationRunId, reportHash: row.validationReportHash };
  const cached = verifiedReports?.get(identity);
  if (cached) return cached;
  const [stored] = yield* awaitPort(transaction.select({
    reportEnvelope: workshopValidationRunLineage.reportEnvelope,
  }).from(workshopValidationRunLineage).where(and(
    eq(workshopValidationRunLineage.validationRunId, identity.validationRunId),
    eq(workshopValidationRunLineage.reportHash, identity.reportHash),
  )).limit(1));
  if (!stored) return integrityFailure('Workshop validation report changed while it was read');
  let decoded: ReturnType<typeof decodeValidationExecutionReport>;
  try {
    decoded = decodeValidationExecutionReport(stored.reportEnvelope, identity.reportHash);
  } catch (error) {
    return integrityFailure('Workshop validation report is not current-readable', { cause: error });
  }
  const report = decoded.envelope.data;
  if (
    report.status !== 'completed'
    || !reportLineageMatchesRun(report, row, catalogHash)
    || report.summary.errorCount !== row.validationErrorCount
    || report.summary.warningCount !== row.validationWarningCount
    || report.summary.infoCount !== row.validationInfoCount
  ) {
    return integrityFailure('Workshop validation report does not match its run lineage');
  }
  verifiedReports?.set(identity, report.findings, decoded.payloadBytes);
  return report.findings;
});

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
    );
    if (!context?.validation || context.validation.model.status !== 'completed') return null;
    const allFindings = yield* readVerifiedFindings(
      transaction,
      context.row,
      context.validation.catalogHash,
      options.verifiedReports,
    );
    const findings = allFindings.slice(
      address.offset,
      address.offset + WORKSHOP_EDITOR_VALIDATION_FINDINGS_PAGE_SIZE,
    );
    const nextOffset = address.offset + findings.length < allFindings.length
      ? address.offset + findings.length
      : null;
    return workshopAuthoringValidationFindingsPageSchemaV1.parse({
      validationRunId: context.row.validationRunId,
      findings,
      total: allFindings.length,
      nextOffset,
    });
  }));
}
