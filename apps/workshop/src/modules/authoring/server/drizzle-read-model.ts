import 'server-only';

import {
  WORKSHOP_EDITOR_BASIC_MAX_BYTES,
  WORKSHOP_EDITOR_ENTRY_MAX_BYTES,
  WORKSHOP_EDITOR_README_MAX_BYTES,
  WORKSHOP_EDITOR_RELATIONS_MAX_BYTES,
  WORKSHOP_EDITOR_STYLE_MAX_BYTES,
  WORKSHOP_EDITOR_VALIDATION_FINDINGS_PAGE_SIZE,
  workshopAuthoringCanonicalDocumentByteLength,
  workshopAuthoringTextByteLength,
  workshopAuthoringAssetsReadModelSchemaV1,
  workshopAuthoringDashboardSchemaV1,
  workshopAuthoringEditorBasicSchemaV1,
  workshopAuthoringEditorReadModelSchemaV1,
  workshopAuthoringEditorRelationsSchemaV1,
  workshopAuthoringEntryListSchemaV1,
  workshopAuthoringEntryReadModelSchemaV1,
  workshopAuthoringReadmeReadModelSchemaV1,
  workshopAuthoringStyleListSchemaV1,
  workshopAuthoringStyleReadModelSchemaV1,
  workshopAuthoringValidationFindingsPageSchemaV1,
  workshopDraftAssetContentVersion,
  type WorkshopAuthoringAssetDescriptorV1,
  type WorkshopAuthoringDashboardActionV1,
  type WorkshopAuthoringDashboardPackageV1,
  type WorkshopAuthoringDashboardRejectionV1,
  type WorkshopAuthoringDashboardStageV1,
  type WorkshopAuthoringValidationReadModelV1,
} from '@/modules/authoring/domain';
import {
  WORKSHOP_COVER_ASSET_PATH,
  WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES,
} from '@/modules/assets/domain';
import {
  draftStylePathSchemaV1,
  entryIdSchema,
  projectDraftEntryPlatformIdentity,
  type AuthoringDraftDataV1,
  type BlobId,
  type DraftEntryV1,
} from '@/modules/content/domain';
import {
  hasWorkshopCapability,
  WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES,
  type WorkshopActor,
} from '@/modules/identity/domain';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import {
  publicationRetryAvailableAt,
} from '@/modules/publication/server/retry-availability';
import { reviewDecisionDetailsCodec } from '@/modules/review/domain';
import { compareBinaryText } from '@/modules/resolution/domain';
import {
  submissionContentCodec,
  type ValidationExecutionReportDataV1,
} from '@/modules/validation/domain';
import {
  decodeValidationExecutionReport,
  sha256CanonicalJson,
} from '@/modules/validation/server/canonical';
import type {
  WorkshopValidationCatalogPort,
} from '@/modules/validation/server/catalog';
import {
  createDrizzleWorkshopValidationCatalogPort,
} from '@/modules/validation/server/drizzle-catalog';
import {
  ACTIVE_WORKSHOP_VALIDATION_RULESET_VERSION,
} from '@/modules/validation/server/ruleset-version';
import {
  workshopAuthoringDrafts,
  workshopDraftPrivateImageReferences,
  workshopPackageReleaseAuthoringSnapshots,
  workshopPackageReleaseAssetLineage,
  workshopPackageReleases,
  workshopPackages,
  workshopPackageVersionWorkflows,
  workshopPrivateImageObjects,
  workshopProfileUsage,
  workshopPublicationAttempts,
  workshopReleasePublications,
  workshopReviewDecisions,
  workshopSubmissionPrivateImageReferences,
  workshopSubmissionLineage,
  workshopSubmissions,
  workshopValidationRunLineage,
  workshopValidationSnapshots,
} from '@/platform/database/schema';
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
  sql,
  type SQL,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import {
  readMaterializedAuthoringDraft,
  readMaterializedAuthoringDrafts,
} from '@/modules/content/server/drizzle-draft-slices';
import {
  assertWorkshopBrowserJsonSize,
  WorkshopBrowserJsonResponseTooLargeError,
} from '@/platform/browser-json';
import {
  WORKSHOP_AUTHORING_READ_RESPONSE_MAX_BYTES,
  WorkshopAuthoringReadModelError,
  type WorkshopAuthoringReadModel,
} from './read-model';
import {
  projectAuthorPublication,
  projectAuthorPublicationStage,
} from './publication-projection';

type PackageType = 'dlc' | 'mod';
type WorkItemStatus =
  | 'draft'
  | 'awaiting_review'
  | 'rejected'
  | 'approved'
  | 'published';

type DraftContextRow = Readonly<{
  packageRecordId: string;
  packageId: string | null;
  packageType: PackageType;
  slug: string;
  ownerProfileId: string | null;
  firstPublishedAt: Date | null;
  deletedAt: Date | null;
  workItemId: string;
  workflowStatus: WorkItemStatus;
  baseReleaseId: string | null;
  revisedFromSubmissionId: string | null;
  workflowCompletedAt: Date | null;
  activeWorkItemId: string | null;
  draftId: string;
  revision: number;
  contentEnvelope: unknown;
  contentHash: string;
  payloadBytes: number;
  baseContentHash: string;
  basePayloadBytes: number;
  frozenAt: Date | null;
  draftUpdatedAt: Date;
  baseReleaseVersion: string | null;
  baseReleasePublishedAt: Date | null;
  latestReleaseId: string | null;
  latestReleaseVersion: string | null;
  latestReleasePublishedAt: Date | null;
  workItemReleaseId: string | null;
  submissionId: string | null;
  submissionDraftId: string | null;
  submissionRevision: number | null;
  submissionSnapshotId: string | null;
  submissionSnapshotHash: string | null;
  submissionValidationRunId: string | null;
  submissionRulesetVersion: string | null;
  submissionReportHash: string | null;
  submissionVersion: string | null;
  submittedAt: Date | null;
}>;

type PublicationEvidenceRow = Readonly<{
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
  persistedSnapshotSourceDraftHash: string | null;
  snapshotPackageRecordId: string | null;
  snapshotPackageId: string | null;
  snapshotPackageType: string | null;
  snapshotWorkItemId: string | null;
  snapshotDraftId: string | null;
  snapshotRevision: string | null;
  snapshotSourceDraftHash: string | null;
  snapshotCatalogHash: string | null;
  snapshotBaseReleaseId: string | null;
  snapshotBaseReleaseVersion: string | null;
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
}> & PublicationEvidenceRow;

type EditorContextRow = DraftContextRow & EditorEvidenceRow;

type DashboardRow = Readonly<{
  packageRecordId: string;
  packageId: string | null;
  packageType: PackageType;
  createdByProfileId: string;
  slug: string;
  ownerProfileId: string | null;
  firstPublishedAt: Date | null;
  deletedAt: Date | null;
  packageCreatedAt: Date;
  packageUpdatedAt: Date;
  workItemId: string | null;
  workflowStatus: WorkItemStatus | null;
  workflowUpdatedAt: Date | null;
  workflowCompletedAt: Date | null;
  draftId: string | null;
  revision: number | null;
  contentEnvelope: unknown;
  contentHash: string | null;
  payloadBytes: number | null;
  baseContentHash: string | null;
  basePayloadBytes: number | null;
  frozenAt: Date | null;
  draftUpdatedAt: Date | null;
  validationRunId: string | null;
  validationRevision: number | null;
  validationStatus: 'queued' | 'running' | 'completed' | 'failed' | null;
  validationCreatedAt: Date | null;
  validationStartedAt: Date | null;
  validationCompletedAt: Date | null;
  validationUpdatedAt: Date | null;
  submissionId: string | null;
  submissionDraftId: string | null;
  submissionRevision: number | null;
  submissionContentEnvelope: unknown;
  submissionContentHash: string | null;
  submissionPayloadBytes: number | null;
  submissionVersion: string | null;
  submittedAt: Date | null;
  decisionId: string | null;
  decisionOutcome: 'approved' | 'rejected' | null;
  decisionDetailsEnvelope: unknown;
  decisionDetailsHash: string | null;
  decidedAt: Date | null;
  workItemReleaseId: string | null;
  latestReleaseId: string | null;
  latestReleaseVersion: string | null;
  latestReleasePublishedAt: Date | null;
}> & PublicationEvidenceRow;

type LoadedDraftContext = Readonly<{
  actor: WorkshopActor;
  row: DraftContextRow;
  draft: AuthoringDraftDataV1;
}>;

type LoadedEditorContext = Readonly<{
  actor: WorkshopActor;
  row: EditorContextRow;
  draft: AuthoringDraftDataV1;
  validation: Readonly<{
    model: WorkshopAuthoringValidationReadModelV1;
    report: ValidationExecutionReportDataV1 | null;
  }> | null;
}>;

function integrityFailure(message: string): never {
  throw new WorkshopAuthoringReadModelError(
    'AUTHORING_READ_MODEL_INTEGRITY_FAILED',
    message,
  );
}

function requireSectionBytes(section: string, value: unknown, limit: number): number {
  const byteLength = workshopAuthoringCanonicalDocumentByteLength(value);
  if (byteLength > limit) {
    throw new WorkshopAuthoringReadModelError(
      'AUTHORING_SECTION_TOO_LARGE',
      `Workshop editor ${section} exceeds its safe response limit`,
    );
  }
  return byteLength;
}

function requireTextBytes(section: string, value: string, limit: number): number {
  const byteLength = workshopAuthoringTextByteLength(value);
  if (byteLength > limit) {
    throw new WorkshopAuthoringReadModelError(
      'AUTHORING_SECTION_TOO_LARGE',
      `Workshop editor ${section} exceeds its safe response limit`,
    );
  }
  return byteLength;
}

function boundedResponse<Result>(section: string, result: Result): Result {
  try {
    assertWorkshopBrowserJsonSize(
      { schemaVersion: 1, data: result },
      WORKSHOP_AUTHORING_READ_RESPONSE_MAX_BYTES,
    );
  } catch (error) {
    if (!(error instanceof WorkshopBrowserJsonResponseTooLargeError)) throw error;
    throw new WorkshopAuthoringReadModelError(
      'AUTHORING_SECTION_TOO_LARGE',
      `Workshop editor ${section} response exceeds its safe response limit`,
    );
  }
  return result;
}

function canReadPackage(
  actor: WorkshopActor,
  packageType: PackageType,
  ownerProfileId: string | null,
): boolean {
  if (packageType === 'dlc') return hasWorkshopCapability(actor, 'manage_dlc');
  return ownerProfileId === actor.profileId;
}

function canMutatePackage(actor: WorkshopActor, packageType: PackageType): boolean {
  return hasWorkshopCapability(
    actor,
    packageType === 'dlc' ? 'manage_dlc' : 'edit_owned_mod',
  );
}

function packageAccessCondition(actor: WorkshopActor): SQL {
  const ownedMod = sql`${workshopPackages.type} = 'mod'
    and ${workshopPackages.ownerProfileId} = ${actor.profileId}`;
  if (hasWorkshopCapability(actor, 'manage_dlc')) {
    return sql`((${ownedMod}) or ${workshopPackages.type} = 'dlc')`;
  }
  return ownedMod;
}

function latestWorkflowSubquery(transaction: WorkshopDatabaseTransaction) {
  return transaction.select({
    workItemId: workshopPackageVersionWorkflows.workItemId,
    packageRecordId: workshopPackageVersionWorkflows.packageRecordId,
    status: workshopPackageVersionWorkflows.status,
    baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
    completedAt: workshopPackageVersionWorkflows.completedAt,
    createdAt: workshopPackageVersionWorkflows.createdAt,
    updatedAt: workshopPackageVersionWorkflows.updatedAt,
    selectionRank: sql<number>`row_number() over (
      partition by ${workshopPackageVersionWorkflows.packageRecordId}
      order by
        case when ${workshopPackageVersionWorkflows.completedAt} is null then 0 else 1 end,
        ${workshopPackageVersionWorkflows.createdAt} desc,
        ${workshopPackageVersionWorkflows.workItemId} desc
    )`.as('workflow_selection_rank'),
  }).from(workshopPackageVersionWorkflows).as('authoring_selected_workflows');
}

function latestValidationSubquery(transaction: WorkshopDatabaseTransaction) {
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
  }).from(workshopValidationRunLineage).as('authoring_latest_validation_runs');
}

function latestReleaseSubquery(transaction: WorkshopDatabaseTransaction) {
  return transaction.select({
    releaseId: workshopPackageReleases.releaseId,
    packageRecordId: workshopPackageReleases.packageRecordId,
    version: workshopPackageReleases.version,
    publishedAt: workshopPackageReleases.publishedAt,
    semverRank: sql<number>`row_number() over (
      partition by ${workshopPackageReleases.packageRecordId}
      order by
        split_part(${workshopPackageReleases.version}, '.', 1)::numeric desc,
        split_part(${workshopPackageReleases.version}, '.', 2)::numeric desc,
        split_part(${workshopPackageReleases.version}, '.', 3)::numeric desc
    )`.as('semver_rank'),
  }).from(workshopPackageReleases).as('authoring_latest_releases');
}

function workItemReleaseSubquery(transaction: WorkshopDatabaseTransaction) {
  return transaction.select({
    releaseId: workshopPackageReleases.releaseId,
    packageRecordId: workshopPackageReleases.packageRecordId,
    workItemId: workshopSubmissions.workItemId,
  }).from(workshopPackageReleases).innerJoin(
    workshopPackageReleaseAuthoringSnapshots,
    eq(
      workshopPackageReleaseAuthoringSnapshots.releaseId,
      workshopPackageReleases.releaseId,
    ),
  ).innerJoin(
    workshopSubmissions,
    eq(
      workshopSubmissions.submissionId,
      workshopPackageReleaseAuthoringSnapshots.sourceSubmissionId,
    ),
  ).as('authoring_work_item_releases');
}

function latestAttemptSubquery(transaction: WorkshopDatabaseTransaction) {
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
  }).from(workshopPublicationAttempts).as('authoring_latest_publication_attempts');
}

function publicationEvidenceSelection(
  latestAttempt: ReturnType<typeof latestAttemptSubquery>,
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
    )`,
    attemptId: latestAttempt.attemptId,
    attemptStatus: latestAttempt.status,
    attemptGeneration: latestAttempt.generation,
    attemptWorkflowRunId: latestAttempt.workflowRunId,
    attemptFailureEnvelope: latestAttempt.failureEnvelope,
    attemptFailureHash: latestAttempt.failureHash,
  };
}

async function decodeDraft(
  transaction: WorkshopDatabaseTransaction,
  row: Readonly<{
    draftId: string;
    revision: number;
    contentEnvelope: unknown;
    contentHash: string;
    payloadBytes: number;
    baseContentHash: string;
    basePayloadBytes: number;
  }>,
): Promise<AuthoringDraftDataV1> {
  try {
    return (await readMaterializedAuthoringDraft(transaction, row)).data;
  } catch {
    return integrityFailure('The persisted Workshop Draft is not canonical and current-readable');
  }
}

function releaseDescriptor(
  releaseId: string | null,
  version: string | null,
  publishedAt: Date | null,
) {
  if (releaseId === null && version === null && publishedAt === null) return null;
  if (!releaseId || !version || !publishedAt) {
    return integrityFailure('Workshop release descriptor lineage is incomplete');
  }
  return { releaseId, version, publishedAt: publishedAt.toISOString() };
}

function maximumTimestamp(...values: readonly (Date | null | undefined)[]): string {
  const dates = values.filter((value): value is Date => value instanceof Date);
  if (dates.length === 0) return integrityFailure('Workshop read model has no change timestamp');
  return new Date(Math.max(...dates.map((value) => value.getTime()))).toISOString();
}

function assertDraftFreezeByWorkflow(
  workflowStatus: WorkItemStatus,
  frozenAt: Date | null,
): void {
  if ((workflowStatus === 'draft') !== (frozenAt === null)) {
    return integrityFailure('Workshop Draft freeze state does not match its workflow');
  }
}

type CurrentValidationIdentity = Readonly<{
  rulesetVersion: string;
  catalogHash: string;
}>;

function decodeValidation(
  row: EditorContextRow,
  draft: AuthoringDraftDataV1,
  current: CurrentValidationIdentity | null,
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
    || !row.persistedSnapshotSourceDraftHash
    || !row.snapshotPackageRecordId
    || !row.snapshotPackageId
    || !row.snapshotPackageType
    || !row.snapshotWorkItemId
    || !row.snapshotDraftId
    || !row.snapshotRevision
    || !row.snapshotSourceDraftHash
    || !row.snapshotCatalogHash
  ) {
    return integrityFailure('Workshop validation identity is incomplete');
  }

  if (
    row.persistedSnapshotHash !== row.validationSnapshotHash
    || row.snapshotPackageRecordId !== row.packageRecordId
    || row.snapshotPackageId !== row.packageId
    || row.snapshotPackageType !== row.packageType
    || row.snapshotWorkItemId !== row.workItemId
    || row.snapshotDraftId !== row.draftId
    || row.snapshotRevision !== String(row.validationRevision)
    || row.snapshotSourceDraftHash !== row.persistedSnapshotSourceDraftHash
    || row.validationRevision > row.revision
    || (
      row.validationRevision === row.revision
      && row.snapshotSourceDraftHash !== row.contentHash
    )
    || row.snapshotBaseReleaseId !== row.baseReleaseId
    || row.snapshotBaseReleaseVersion !== row.baseReleaseVersion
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
    if (row.snapshotCatalogHash !== current.catalogHash) staleReasons.push('catalog_changed');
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
  if (!row.validationStartedAt) {
    return integrityFailure('Started Workshop validation has no start timestamp');
  }
  if (row.validationStatus === 'running') {
    if (row.validationReportEnvelope !== null || row.validationCompletedAt !== null) {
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

  let report: ValidationExecutionReportDataV1;
  try {
    report = decodeValidationExecutionReport(
      row.validationReportEnvelope,
      row.validationReportHash,
    ).envelope.data;
  } catch (error) {
    if (error instanceof WorkshopAuthoringReadModelError) throw error;
    return integrityFailure('Workshop validation report is not current-readable');
  }
  if (
    report.status !== row.validationStatus
    || report.validationRunId !== row.validationRunId
    || report.snapshotId !== row.validationSnapshotId
    || report.draftId !== row.draftId
    || report.revision !== row.validationRevision
    || report.snapshotHash !== row.validationSnapshotHash
    || report.rulesetVersion !== row.validationRulesetVersion
    || report.sourceDraftHash !== row.snapshotSourceDraftHash
    || report.catalogHash !== row.snapshotCatalogHash
  ) {
    return integrityFailure('Workshop validation report does not match its run lineage');
  }

  if (report.status === 'failed') {
    return {
      model: {
        ...identity,
        status: 'failed',
        startedAt: row.validationStartedAt.toISOString(),
        failedAt: row.validationCompletedAt.toISOString(),
        failure: report.failure,
        canSubmit: false,
      },
      report,
    };
  }
  if (
    row.validationErrorCount !== report.summary.errorCount
    || row.validationWarningCount !== report.summary.warningCount
    || row.validationInfoCount !== report.summary.infoCount
  ) {
    return integrityFailure('Workshop validation finding counts do not match the report');
  }
  if (purpose === 'submission_evidence' && report.summary.gate !== 'passed') {
    return integrityFailure('Workshop submission is not bound to a passing validation report');
  }
  // Keeping the decoded Draft live here makes the integrity dependency explicit:
  // no report reaches a browser unless the source Draft also decoded successfully.
  void draft;
  return {
    model: {
      ...identity,
      status: 'completed',
      startedAt: row.validationStartedAt.toISOString(),
      completedAt: row.validationCompletedAt.toISOString(),
      summary: report.summary,
      canSubmit: purpose === 'draft_gate' && report.summary.gate === 'passed' && !isStale,
    },
    report,
  };
}

type RejectionEvidence = Readonly<{
  submissionId: string | null;
  decisionId: string | null;
  outcome: 'approved' | 'rejected' | null;
  detailsEnvelope: unknown;
  detailsHash: string | null;
  decidedAt: Date | null;
}>;

function decodeRejection(evidence: RejectionEvidence) {
  if (
    !evidence.submissionId
    || !evidence.decisionId
    || evidence.outcome !== 'rejected'
    || evidence.detailsEnvelope === null
    || !evidence.detailsHash
    || !evidence.decidedAt
  ) {
    return integrityFailure('Workshop rejection lineage is incomplete');
  }
  try {
    if (
      sha256CanonicalJson(evidence.detailsEnvelope).sha256
      !== evidence.detailsHash
    ) {
      return integrityFailure('Workshop review decision hash does not match');
    }
    const details = reviewDecisionDetailsCodec.decode(evidence.detailsEnvelope).data;
    if (details.outcome !== 'rejected') {
      return integrityFailure('Workshop rejection details do not match the decision');
    }
    return {
      reason: details.reason,
      feedback: details.feedback,
    };
  } catch (error) {
    if (error instanceof WorkshopAuthoringReadModelError) throw error;
    return integrityFailure('Workshop review decision is not current-readable');
  }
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

function projectPublication(row: PublicationEvidenceRow) {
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
    return integrityFailure('Workshop publication lineage is incomplete');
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
  } catch (error) {
    if (error instanceof WorkshopAuthoringReadModelError) throw error;
    return integrityFailure('Workshop publication state is not current-readable');
  }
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
    return integrityFailure('Approved Workshop decision is not current-readable');
  }
}

function assertEditorLineageByStatus(row: EditorContextRow): void {
  const hasSubmission = row.submissionId !== null;
  const hasDecision = row.decisionId !== null || row.decisionOutcome !== null;
  const hasPublication = row.releasePublicationId !== null;

  if (row.workflowStatus === 'draft') {
    if (hasSubmission || hasDecision || hasPublication) {
      return integrityFailure('Editable Workshop workflow carries terminal evidence');
    }
    return;
  }
  if (!hasSubmission) {
    return integrityFailure('Non-draft Workshop workflow has no submission');
  }
  if (row.workflowStatus === 'awaiting_review') {
    if (hasDecision || hasPublication) {
      return integrityFailure('Pending Workshop review carries a decision');
    }
    return;
  }
  if (row.workflowStatus === 'rejected') {
    if (row.decisionOutcome !== 'rejected' || hasPublication) {
      return integrityFailure('Rejected Workshop workflow lineage is inconsistent');
    }
    void projectRejection(row);
    return;
  }

  assertApprovedDecision(row);
  const publication = projectPublication(row);
  if (!hasPublication || !publication) {
    return integrityFailure('Approved Workshop publication state is inconsistent');
  }
  try {
    projectAuthorPublicationStage(row.workflowStatus, publication.status);
  } catch {
    return integrityFailure('Approved Workshop publication state is inconsistent');
  }
}

async function loadDraftContext(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
): Promise<LoadedDraftContext | null> {
  const activeWorkflow = alias(
    workshopPackageVersionWorkflows,
    'authoring_active_workflow',
  );
  const baseRelease = alias(workshopPackageReleases, 'authoring_base_release');
  const workItemRelease = workItemReleaseSubquery(transaction);
  const latestRelease = latestReleaseSubquery(transaction);

  const [row] = await transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    packageId: workshopPackages.packageId,
    packageType: workshopPackages.type,
    slug: workshopPackages.slug,
    ownerProfileId: workshopPackages.ownerProfileId,
    firstPublishedAt: workshopPackages.firstPublishedAt,
    deletedAt: workshopPackages.deletedAt,
    workItemId: workshopPackageVersionWorkflows.workItemId,
    workflowStatus: workshopPackageVersionWorkflows.status,
    baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
    revisedFromSubmissionId: workshopPackageVersionWorkflows.revisedFromSubmissionId,
    workflowCompletedAt: workshopPackageVersionWorkflows.completedAt,
    activeWorkItemId: activeWorkflow.workItemId,
    draftId: workshopAuthoringDrafts.draftId,
    revision: workshopAuthoringDrafts.revision,
    contentEnvelope: workshopAuthoringDrafts.contentEnvelope,
    contentHash: workshopAuthoringDrafts.contentHash,
    payloadBytes: workshopAuthoringDrafts.payloadBytes,
    baseContentHash: workshopAuthoringDrafts.baseContentHash,
    basePayloadBytes: workshopAuthoringDrafts.basePayloadBytes,
    frozenAt: workshopAuthoringDrafts.frozenAt,
    draftUpdatedAt: workshopAuthoringDrafts.updatedAt,
    baseReleaseVersion: baseRelease.version,
    baseReleasePublishedAt: baseRelease.publishedAt,
    latestReleaseId: latestRelease.releaseId,
    latestReleaseVersion: latestRelease.version,
    latestReleasePublishedAt: latestRelease.publishedAt,
    workItemReleaseId: workItemRelease.releaseId,
    submissionId: workshopSubmissionLineage.submissionId,
    submissionDraftId: workshopSubmissionLineage.draftId,
    submissionRevision: workshopSubmissionLineage.revision,
    submissionSnapshotId: workshopSubmissionLineage.snapshotId,
    submissionSnapshotHash: workshopSubmissionLineage.snapshotHash,
    submissionValidationRunId: workshopSubmissionLineage.validationRunId,
    submissionRulesetVersion: workshopSubmissionLineage.rulesetVersion,
    submissionReportHash: workshopSubmissionLineage.reportHash,
    submissionVersion: workshopSubmissionLineage.version,
    submittedAt: workshopSubmissionLineage.submittedAt,
  }).from(workshopAuthoringDrafts).innerJoin(
    workshopPackageVersionWorkflows,
    eq(
      workshopPackageVersionWorkflows.workItemId,
      workshopAuthoringDrafts.workItemId,
    ),
  ).innerJoin(
    workshopPackages,
    eq(
      workshopPackages.packageRecordId,
      workshopPackageVersionWorkflows.packageRecordId,
    ),
  ).leftJoin(
    activeWorkflow,
    and(
      eq(activeWorkflow.packageRecordId, workshopPackages.packageRecordId),
      isNull(activeWorkflow.completedAt),
    ),
  ).leftJoin(
    baseRelease,
    and(
      eq(baseRelease.packageRecordId, workshopPackages.packageRecordId),
      eq(baseRelease.releaseId, workshopPackageVersionWorkflows.baseReleaseId),
    ),
  ).leftJoin(
    latestRelease,
    and(
      eq(latestRelease.packageRecordId, workshopPackages.packageRecordId),
      eq(latestRelease.semverRank, 1),
    ),
  ).leftJoin(
    workItemRelease,
    and(
      eq(workItemRelease.packageRecordId, workshopPackages.packageRecordId),
      eq(workItemRelease.workItemId, workshopPackageVersionWorkflows.workItemId),
    ),
  ).leftJoin(
    workshopSubmissionLineage,
    eq(workshopSubmissionLineage.workItemId, workshopPackageVersionWorkflows.workItemId),
  ).where(and(
    eq(workshopAuthoringDrafts.draftId, draftId),
    packageAccessCondition(actor),
  )).limit(1);

  if (!row) return null;
  const typedRow = row as DraftContextRow;
  if (
    !typedRow.packageId
    || !canReadPackage(
      actor,
      typedRow.packageType,
      typedRow.ownerProfileId,
    )
  ) {
    return null;
  }
  if (
    typedRow.baseReleaseId !== null
    && (!typedRow.baseReleaseVersion || !typedRow.baseReleasePublishedAt)
  ) {
    return integrityFailure('Workshop Draft base release is missing');
  }
  assertDraftFreezeByWorkflow(typedRow.workflowStatus, typedRow.frozenAt);
  if (
    typedRow.workflowStatus === 'published'
    && typedRow.workItemReleaseId === null
  ) {
    return integrityFailure('Published Workshop workflow has no release');
  }
  if (
    typedRow.workflowStatus !== 'published'
    && typedRow.workItemReleaseId !== null
  ) {
    return integrityFailure('Non-published Workshop workflow has a release');
  }
  const draft = await decodeDraft(transaction, typedRow);
  return {
    actor,
    row: typedRow,
    draft,
  };
}

async function loadEditorEvidence(
  transaction: WorkshopDatabaseTransaction,
  context: LoadedDraftContext,
): Promise<EditorEvidenceRow> {
  const revisedSubmission = alias(workshopSubmissionLineage, 'authoring_revised_submission');
  const revisedDecision = alias(workshopReviewDecisions, 'authoring_revised_decision');
  const latestValidation = latestValidationSubquery(transaction);
  const latestAttempt = latestAttemptSubquery(transaction);

  const [row] = await transaction.select({
    validationRunId: latestValidation.validationRunId,
    validationSnapshotId: latestValidation.snapshotId,
    validationRevision: latestValidation.revision,
    validationRulesetVersion: latestValidation.rulesetVersion,
    validationSnapshotHash: latestValidation.snapshotHash,
    validationStatus: latestValidation.status,
    validationReportEnvelope: latestValidation.reportEnvelope,
    validationReportHash: latestValidation.reportHash,
    validationErrorCount: latestValidation.errorCount,
    validationWarningCount: latestValidation.warningCount,
    validationInfoCount: latestValidation.infoCount,
    validationCreatedAt: latestValidation.createdAt,
    validationStartedAt: latestValidation.startedAt,
    validationCompletedAt: latestValidation.completedAt,
    persistedSnapshotHash: workshopValidationSnapshots.snapshotHash,
    persistedSnapshotSourceDraftHash: workshopValidationSnapshots.sourceDraftHash,
    snapshotPackageRecordId: sql<string | null>`
      ${workshopValidationSnapshots.contentEnvelope} #>> '{data,packageRecordId}'
    `,
    snapshotPackageId: sql<string | null>`
      ${workshopValidationSnapshots.contentEnvelope} #>> '{data,packageId}'
    `,
    snapshotPackageType: sql<string | null>`
      ${workshopValidationSnapshots.contentEnvelope} #>> '{data,packageType}'
    `,
    snapshotWorkItemId: sql<string | null>`
      ${workshopValidationSnapshots.contentEnvelope} #>> '{data,workItemId}'
    `,
    snapshotDraftId: sql<string | null>`
      ${workshopValidationSnapshots.contentEnvelope} #>> '{data,draftId}'
    `,
    snapshotRevision: sql<string | null>`
      ${workshopValidationSnapshots.contentEnvelope} #>> '{data,revision}'
    `,
    snapshotSourceDraftHash: sql<string | null>`
      ${workshopValidationSnapshots.contentEnvelope} #>> '{data,sourceDraftHash}'
    `,
    snapshotCatalogHash: sql<string | null>`
      ${workshopValidationSnapshots.contentEnvelope} #>> '{data,catalogHash}'
    `,
    snapshotBaseReleaseId: sql<string | null>`
      ${workshopValidationSnapshots.contentEnvelope} #>> '{data,baseRelease,releaseId}'
    `,
    snapshotBaseReleaseVersion: sql<string | null>`
      ${workshopValidationSnapshots.contentEnvelope} #>> '{data,baseRelease,version}'
    `,
    decisionId: workshopReviewDecisions.decisionId,
    decisionOutcome: workshopReviewDecisions.outcome,
    decisionDetailsEnvelope: workshopReviewDecisions.detailsEnvelope,
    decisionDetailsHash: workshopReviewDecisions.detailsHash,
    decidedAt: workshopReviewDecisions.decidedAt,
    revisedSubmissionId: revisedSubmission.submissionId,
    revisedDecisionId: revisedDecision.decisionId,
    revisedDecisionOutcome: revisedDecision.outcome,
    revisedDecisionDetailsEnvelope: revisedDecision.detailsEnvelope,
    revisedDecisionDetailsHash: revisedDecision.detailsHash,
    revisedDecidedAt: revisedDecision.decidedAt,
    ...publicationEvidenceSelection(latestAttempt),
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
    workshopValidationSnapshots,
    eq(workshopValidationSnapshots.snapshotId, latestValidation.snapshotId),
  ).leftJoin(
    workshopSubmissionLineage,
    eq(workshopSubmissionLineage.workItemId, workshopPackageVersionWorkflows.workItemId),
  ).leftJoin(
    workshopReviewDecisions,
    eq(workshopReviewDecisions.submissionId, workshopSubmissionLineage.submissionId),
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
    workshopReleasePublications,
    eq(workshopReleasePublications.submissionId, workshopSubmissionLineage.submissionId),
  ).leftJoin(
    latestAttempt,
    and(
      eq(
        latestAttempt.releasePublicationId,
        workshopReleasePublications.releasePublicationId,
      ),
      eq(latestAttempt.selectionRank, 1),
    ),
  ).where(and(
    eq(workshopAuthoringDrafts.draftId, context.row.draftId),
    eq(workshopPackageVersionWorkflows.workItemId, context.row.workItemId),
  )).limit(1);

  if (!row) return integrityFailure('Workshop editor evidence source is missing');
  return row as EditorEvidenceRow;
}

async function loadEditorContext(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
  validationCatalog: WorkshopValidationCatalogPort<WorkshopDatabaseTransaction>,
): Promise<LoadedEditorContext | null> {
  const context = await loadDraftContext(transaction, actor, draftId);
  if (!context) return null;
  const evidence = await loadEditorEvidence(transaction, context);
  const row: EditorContextRow = { ...context.row, ...evidence };
  assertEditorLineageByStatus(row);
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
        catalogHash: (await validationCatalog.readCurrent(transaction)).catalogHash,
      }
    : null;
  return {
    ...context,
    row,
    validation: decodeValidation(row, context.draft, currentValidation),
  };
}

function dashboardStage(row: DashboardRow): WorkshopAuthoringDashboardStageV1 {
  if (row.deletedAt) return 'removed';
  if (!row.workflowStatus) {
    return integrityFailure('Workshop package has no version workflow');
  }
  if (
    row.workflowStatus === 'draft'
    && row.validationRunId
    && row.validationRevision === row.revision
    && (row.validationStatus === 'queued' || row.validationStatus === 'running')
  ) {
    return 'validating';
  }
  if (row.workflowStatus === 'approved' || row.workflowStatus === 'published') {
    const publication = projectPublication(row);
    if (!publication) {
      return integrityFailure('Approved Workshop package has no publication');
    }
    try {
      return projectAuthorPublicationStage(row.workflowStatus, publication.status);
    } catch {
      return integrityFailure('Workshop package publication state is inconsistent');
    }
  }
  if (row.releasePublicationId !== null) {
    return integrityFailure('Pre-approval Workshop package carries publication evidence');
  }
  return row.workflowStatus;
}

function dashboardActions(
  row: DashboardRow,
  stage: WorkshopAuthoringDashboardStageV1,
  canMutate: boolean,
): readonly WorkshopAuthoringDashboardActionV1[] {
  if (stage === 'removed') {
    return [];
  }
  if (stage === 'draft') {
    if (!row.draftId) return integrityFailure('Editable Workshop package has no Draft');
    if (canMutate) return [{ kind: 'edit', draftId: row.draftId }];
    return row.latestReleaseId ? [{ kind: 'release', releaseId: row.latestReleaseId }] : [];
  }
  if (stage === 'validating') {
    if (!row.validationRunId || !row.draftId) {
      return integrityFailure('Validating Workshop package has no action target');
    }
    return canMutate
      ? [
          {
            kind: 'validation',
            draftId: row.draftId,
            validationRunId: row.validationRunId,
          },
          { kind: 'edit', draftId: row.draftId },
        ]
      : [{
          kind: 'validation',
          draftId: row.draftId,
          validationRunId: row.validationRunId,
        }];
  }
  if (stage === 'awaiting_review') {
    if (!row.submissionId || !row.draftId) {
      return integrityFailure('Submitted Workshop package has no action target');
    }
    return [{ kind: 'review', draftId: row.draftId, submissionId: row.submissionId }];
  }
  if (stage === 'rejected') {
    if (!row.submissionId || row.decisionOutcome !== 'rejected') {
      return integrityFailure('Rejected Workshop package has no rejection');
    }
    if (canMutate) return [{ kind: 'revise', submissionId: row.submissionId }];
    if (!row.draftId) return integrityFailure('Rejected Workshop package has no Draft');
    return [{
      kind: 'review',
      draftId: row.draftId,
      submissionId: row.submissionId,
    }];
  }
  if (stage === 'approved' || stage === 'publishing' || stage === 'publish_failed') {
    if (!row.releasePublicationId || !row.draftId) {
      return integrityFailure('Approved Workshop package has no publication');
    }
    return [{
      kind: 'publication',
      draftId: row.draftId,
      releasePublicationId: row.releasePublicationId,
    }];
  }
  if (!row.latestReleaseId) {
    return integrityFailure('Published Workshop package has no release');
  }
  return canMutate
    ? [
        { kind: 'release', releaseId: row.latestReleaseId },
        { kind: 'next_version', packageRecordId: row.packageRecordId },
      ]
    : [{ kind: 'release', releaseId: row.latestReleaseId }];
}

const DASHBOARD_REJECTION_EXCERPT_MAX_CHARS = 280;

// The card joins the decision of its current workflow's submission, which is the
// package's latest rejection whenever the stage is 'rejected'; earlier workflow
// decisions are intentionally not re-queried for other stages.
function dashboardRejection(
  row: DashboardRow,
  stage: WorkshopAuthoringDashboardStageV1,
): WorkshopAuthoringDashboardRejectionV1 | null {
  if (stage !== 'rejected') return null;
  const rejection = decodeRejection({
    submissionId: row.submissionId,
    decisionId: row.decisionId,
    outcome: row.decisionOutcome,
    detailsEnvelope: row.decisionDetailsEnvelope,
    detailsHash: row.decisionDetailsHash,
    decidedAt: row.decidedAt,
  });
  if (!row.decidedAt) {
    return integrityFailure('Rejected Workshop package has no decision timestamp');
  }
  return {
    reasonExcerpt: Array.from(rejection.reason)
      .slice(0, DASHBOARD_REJECTION_EXCERPT_MAX_CHARS)
      .join(''),
    decidedAt: row.decidedAt.toISOString(),
  };
}

type DashboardThumbnailAssets = Readonly<Record<string, Readonly<{
  path: string;
  blobId: BlobId;
}>>>;

function selectDashboardThumbnailAsset(
  assets: DashboardThumbnailAssets,
): readonly [string, DashboardThumbnailAssets[string]] | null {
  const candidates = Object.entries(assets);
  const selected = candidates.find(([, asset]) => (
    asset.path === WORKSHOP_COVER_ASSET_PATH
  )) ?? candidates.sort(([left], [right]) => compareBinaryText(left, right))[0];
  return selected ?? null;
}

function decodeDashboardSubmissionAssets(
  row: DashboardRow,
): DashboardThumbnailAssets | null {
  if (
    !row.submissionId
    || !row.submissionDraftId
    || row.submissionRevision === null
    || row.submissionContentEnvelope === null
    || !row.submissionContentHash
    || row.submissionPayloadBytes === null
    || !row.submissionVersion
  ) {
    return null;
  }
  try {
    const persistedIdentity = sha256CanonicalJson(row.submissionContentEnvelope);
    if (
      persistedIdentity.sha256 !== row.submissionContentHash
      || new TextEncoder().encode(persistedIdentity.canonicalJson).byteLength
        !== row.submissionPayloadBytes
    ) {
      return null;
    }
    const content = submissionContentCodec.decode(row.submissionContentEnvelope).data;
    if (
      content.package.id !== row.packageId
      || content.package.type !== row.packageType
      || content.package.version !== row.submissionVersion
      || row.submissionDraftId !== row.draftId
      || row.submissionRevision !== row.revision
    ) {
      return null;
    }
    return content.assets;
  } catch {
    return null;
  }
}

function dashboardThumbnailPreview(
  row: DashboardRow,
  draft: AuthoringDraftDataV1,
) {
  if (!row.draftId) return null;
  const assets = row.frozenAt === null
    ? draft.assets
    : decodeDashboardSubmissionAssets(row);
  if (!assets) return null;
  const selected = selectDashboardThumbnailAsset(assets);
  if (!selected) return null;
  const [assetId, asset] = selected;
  return {
    kind: 'draft_asset' as const,
    draftId: row.draftId,
    assetId,
    contentVersion: workshopDraftAssetContentVersion(asset.blobId),
  };
}

function projectDashboardPackage(
  row: DashboardRow,
  actor: WorkshopActor,
  draft: AuthoringDraftDataV1 | undefined,
): WorkshopAuthoringDashboardPackageV1 {
  if (
    !row.packageId
    || !row.workItemId
    || !row.workflowStatus
    || !row.draftId
    || row.revision === null
    || !row.contentHash
    || row.payloadBytes === null
    || !row.baseContentHash
    || row.basePayloadBytes === null
    || !row.draftUpdatedAt
    || !draft
  ) {
    return integrityFailure('Workshop package card lineage is incomplete');
  }
  assertDraftFreezeByWorkflow(row.workflowStatus, row.frozenAt);
  const stage = dashboardStage(row);
  const latestRelease = releaseDescriptor(
    row.latestReleaseId,
    row.latestReleaseVersion,
    row.latestReleasePublishedAt,
  );
  if ((row.firstPublishedAt === null) !== (latestRelease === null)) {
    return integrityFailure('Workshop package publication marker does not match its releases');
  }
  if (row.deletedAt !== null && latestRelease === null) {
    return integrityFailure('Removed Workshop package has no published release');
  }
  if (
    (row.workflowStatus === 'published')
    !== (row.workItemReleaseId !== null)
  ) {
    return integrityFailure('Workshop package workflow release lineage is inconsistent');
  }
  if (
    row.workflowStatus === 'published'
    && row.workItemReleaseId !== row.latestReleaseId
  ) {
    return integrityFailure('Published Workshop package card release lineage is incomplete');
  }
  const canMutate = canMutatePackage(actor, row.packageType);
  return {
    packageRecordId: row.packageRecordId,
    packageId: row.packageId,
    packageType: row.packageType,
    createdByProfileId: row.packageType === 'dlc' ? row.createdByProfileId : null,
    slug: row.slug,
    displayName: draft.displayName,
    stage,
    version: draft.version || row.submissionVersion || latestRelease?.version || null,
    isReadOnly: !canMutate || (stage !== 'draft' && stage !== 'validating'),
    removedAt: row.deletedAt?.toISOString() ?? null,
    latestRelease,
    thumbnailPreview: dashboardThumbnailPreview(row, draft),
    latestRejection: dashboardRejection(row, stage),
    actions: [...dashboardActions(row, stage, canMutate)],
    lastChangedAt: maximumTimestamp(
      row.packageCreatedAt,
      row.packageUpdatedAt,
      row.workflowUpdatedAt,
      row.workflowCompletedAt,
      row.draftUpdatedAt,
      row.validationCreatedAt,
      row.validationStartedAt,
      row.validationCompletedAt,
      row.validationUpdatedAt,
      row.submittedAt,
      row.decidedAt,
      row.publicationActivityUpdatedAt,
      row.latestReleasePublishedAt,
      row.deletedAt,
    ),
  };
}

async function readDashboard(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
) {
  const selectedWorkflow = latestWorkflowSubquery(transaction);
  const latestValidation = latestValidationSubquery(transaction);
  const latestRelease = latestReleaseSubquery(transaction);
  const workItemRelease = workItemReleaseSubquery(transaction);
  const latestAttempt = latestAttemptSubquery(transaction);

  const [[usage], rows] = await Promise.all([
    transaction.select({
      unpublishedContentBytes: workshopProfileUsage.unpublishedContentBytes,
      unpublishedPrivateBlobBytes: workshopProfileUsage.unpublishedPrivateBlobBytes,
      privateBlobReservedBytes: workshopProfileUsage.privateBlobReservedBytes,
    }).from(workshopProfileUsage).where(eq(
      workshopProfileUsage.profileId,
      actor.profileId,
    )).limit(1),
    transaction.select({
      packageRecordId: workshopPackages.packageRecordId,
      packageId: workshopPackages.packageId,
      packageType: workshopPackages.type,
      createdByProfileId: workshopPackages.createdByProfileId,
      slug: workshopPackages.slug,
      ownerProfileId: workshopPackages.ownerProfileId,
      firstPublishedAt: workshopPackages.firstPublishedAt,
      deletedAt: workshopPackages.deletedAt,
      packageCreatedAt: workshopPackages.createdAt,
      packageUpdatedAt: workshopPackages.updatedAt,
      workItemId: selectedWorkflow.workItemId,
      workflowStatus: selectedWorkflow.status,
      workflowUpdatedAt: selectedWorkflow.updatedAt,
      workflowCompletedAt: selectedWorkflow.completedAt,
      draftId: workshopAuthoringDrafts.draftId,
      revision: workshopAuthoringDrafts.revision,
      contentEnvelope: workshopAuthoringDrafts.contentEnvelope,
      contentHash: workshopAuthoringDrafts.contentHash,
      payloadBytes: workshopAuthoringDrafts.payloadBytes,
      baseContentHash: workshopAuthoringDrafts.baseContentHash,
      basePayloadBytes: workshopAuthoringDrafts.basePayloadBytes,
      frozenAt: workshopAuthoringDrafts.frozenAt,
      draftUpdatedAt: workshopAuthoringDrafts.updatedAt,
      validationRunId: latestValidation.validationRunId,
      validationRevision: latestValidation.revision,
      validationStatus: latestValidation.status,
      validationCreatedAt: latestValidation.createdAt,
      validationStartedAt: latestValidation.startedAt,
      validationCompletedAt: latestValidation.completedAt,
      validationUpdatedAt: latestValidation.updatedAt,
      submissionId: workshopSubmissionLineage.submissionId,
      submissionDraftId: workshopSubmissionLineage.draftId,
      submissionRevision: workshopSubmissionLineage.revision,
      submissionContentEnvelope: workshopSubmissionLineage.contentEnvelope,
      submissionContentHash: workshopSubmissionLineage.contentHash,
      submissionPayloadBytes: workshopSubmissionLineage.payloadBytes,
      submissionVersion: workshopSubmissionLineage.version,
      submittedAt: workshopSubmissionLineage.submittedAt,
      decisionId: workshopReviewDecisions.decisionId,
      decisionOutcome: workshopReviewDecisions.outcome,
      decisionDetailsEnvelope: workshopReviewDecisions.detailsEnvelope,
      decisionDetailsHash: workshopReviewDecisions.detailsHash,
      decidedAt: workshopReviewDecisions.decidedAt,
      ...publicationEvidenceSelection(latestAttempt),
      workItemReleaseId: workItemRelease.releaseId,
      latestReleaseId: latestRelease.releaseId,
      latestReleaseVersion: latestRelease.version,
      latestReleasePublishedAt: latestRelease.publishedAt,
    }).from(workshopPackages).leftJoin(
      selectedWorkflow,
      and(
        eq(selectedWorkflow.packageRecordId, workshopPackages.packageRecordId),
        eq(selectedWorkflow.selectionRank, 1),
      ),
    ).leftJoin(
      workshopAuthoringDrafts,
      eq(workshopAuthoringDrafts.workItemId, selectedWorkflow.workItemId),
    ).leftJoin(
      latestValidation,
      and(
        eq(latestValidation.draftId, workshopAuthoringDrafts.draftId),
        eq(latestValidation.selectionRank, 1),
      ),
    ).leftJoin(
      workshopSubmissionLineage,
      eq(workshopSubmissionLineage.workItemId, selectedWorkflow.workItemId),
    ).leftJoin(
      workshopReviewDecisions,
      eq(workshopReviewDecisions.submissionId, workshopSubmissionLineage.submissionId),
    ).leftJoin(
      workshopReleasePublications,
      eq(workshopReleasePublications.submissionId, workshopSubmissionLineage.submissionId),
    ).leftJoin(
      latestAttempt,
      and(
        eq(
          latestAttempt.releasePublicationId,
          workshopReleasePublications.releasePublicationId,
        ),
        eq(latestAttempt.selectionRank, 1),
      ),
    ).leftJoin(
      workItemRelease,
      and(
        eq(workItemRelease.packageRecordId, workshopPackages.packageRecordId),
        eq(workItemRelease.workItemId, selectedWorkflow.workItemId),
      ),
    ).leftJoin(
      latestRelease,
      and(
        eq(latestRelease.packageRecordId, workshopPackages.packageRecordId),
        eq(latestRelease.semverRank, 1),
      ),
    ).where(packageAccessCondition(actor)).orderBy(
      desc(workshopPackages.updatedAt),
      asc(workshopPackages.packageId),
    ),
  ]);

  if (!usage) return integrityFailure('Workshop profile usage ledger is missing');
  const typedRows = rows as readonly DashboardRow[];
  const materialized = await readMaterializedAuthoringDrafts(
    transaction,
    typedRows.flatMap((row) => (
      row.draftId
      && row.revision !== null
      && row.contentHash
      && row.payloadBytes !== null
      && row.baseContentHash
      && row.basePayloadBytes !== null
        ? [{
            draftId: row.draftId,
            revision: row.revision,
            contentEnvelope: row.contentEnvelope,
            contentHash: row.contentHash,
            payloadBytes: row.payloadBytes,
            baseContentHash: row.baseContentHash,
            basePayloadBytes: row.basePayloadBytes,
          }]
        : []
    )),
  );
  const packages = typedRows.map((row) => projectDashboardPackage(
    row,
    actor,
    row.draftId ? materialized.get(row.draftId)?.data : undefined,
  )).sort((left, right) => (
    right.lastChangedAt.localeCompare(left.lastChangedAt)
      || left.packageId.localeCompare(right.packageId)
  ));
  const privateBlobUsedBytes = usage.unpublishedPrivateBlobBytes
    + usage.privateBlobReservedBytes;
  return boundedResponse('Dashboard', workshopAuthoringDashboardSchemaV1.parse({
    permissions: {
      canCreateMod: hasWorkshopCapability(actor, 'create_mod'),
      canCreateDlc: hasWorkshopCapability(actor, 'manage_dlc'),
    },
    usage: {
      unpublishedContentBytes: usage.unpublishedContentBytes,
      unpublishedContentQuotaBytes: WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES,
      unpublishedPrivateBlobBytes: usage.unpublishedPrivateBlobBytes,
      privateBlobReservedBytes: usage.privateBlobReservedBytes,
      privateBlobUsedBytes,
      privateBlobQuotaBytes: WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES,
    },
    counts: {
      ownedModCount: typedRows.filter(({ packageType }) => packageType === 'mod').length,
      manageableDlcCount: typedRows.filter(({ packageType }) => packageType === 'dlc').length,
      mutableDraftCount: typedRows.filter((row) => (
        row.deletedAt === null
        && row.workflowStatus === 'draft'
        && row.frozenAt === null
      )).length,
      pendingReviewCount: typedRows.filter(({ workflowStatus, deletedAt }) => (
        deletedAt === null
        && workflowStatus === 'awaiting_review'
      )).length,
      publishedPackageCount: typedRows.filter(({ firstPublishedAt }) => (
        firstPublishedAt !== null
      )).length,
    },
    packages,
  }));
}

function editorPermissions(context: LoadedDraftContext) {
  const { actor, row } = context;
  const removed = row.deletedAt !== null;
  const canMutate = canMutatePackage(actor, row.packageType);
  const editable = !removed
    && row.workflowStatus === 'draft'
    && row.frozenAt === null
    && canMutate;
  return {
    canEdit: editable,
    canValidate: editable,
    canSubmit: editable && hasWorkshopCapability(
      actor,
      row.packageType === 'dlc' ? 'manage_dlc' : 'submit_owned_mod',
    ),
    canDeletePackage: canMutate && !removed && row.firstPublishedAt === null,
    canCreateRejectedRevision: !removed
      && canMutate
      && row.workflowStatus === 'rejected'
      && row.activeWorkItemId === null,
    canCreateNextVersion: !removed
      && canMutate
      && context.row.latestReleaseId !== null
      && row.activeWorkItemId === null,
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

function readEditorShell(context: LoadedEditorContext) {
  const { row, draft } = context;
  if (!row.packageId) return integrityFailure('Workshop package ID is missing');
  const stage = row.workflowStatus === 'approved' || row.workflowStatus === 'published'
    ? projectAuthorPublicationStage(
        row.workflowStatus,
        projectPublication(row)?.status
          ?? integrityFailure('Approved Workshop editor has no publication'),
      )
    : row.workflowStatus;
  return boundedResponse('editor shell', workshopAuthoringEditorReadModelSchemaV1.parse({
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
      frozen: row.frozenAt !== null,
      updatedAt: row.draftUpdatedAt.toISOString(),
    },
    contentSummary: {
      dependencyCount: Object.keys(draft.dependencies).length,
      conflictCount: Object.keys(draft.conflicts).length,
      entryCount: Object.keys(draft.entries).length,
      assetCount: Object.keys(draft.assets).length,
      styleCount: Object.keys(draft.styles).length,
      hasReadme: draft.readme !== null,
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
    rejection: projectRejection(row),
    publication: projectPublication(row),
    permissions: editorPermissions(context),
  }));
}

function entryLabel(entry: DraftEntryV1): string {
  const label = entry.type === 'regex'
    ? entry.content.scriptName
    : entry.content.displayName;
  return Array.from(label).slice(0, 120).join('');
}

function orderedEntries(draft: AuthoringDraftDataV1) {
  return [
    ...draft.ordering.worldbookOrder,
    ...draft.ordering.regexOrder,
  ].map((entryId, order) => {
    const entry = draft.entries[entryId];
    if (!entry) return integrityFailure('Workshop Draft ordering references a missing entry');
    const identity = projectDraftEntryPlatformIdentity(entry);
    return {
      entryId,
      type: entry.type,
      localId: identity.localId,
      label: entryLabel(entry),
      order,
    };
  });
}

function readEditorBasic(context: LoadedDraftContext) {
  const basic = {
    version: context.draft.version,
    displayName: context.draft.displayName,
    summary: context.draft.summary,
  };
  requireSectionBytes('basic information', basic, WORKSHOP_EDITOR_BASIC_MAX_BYTES);
  return boundedResponse('basic information', workshopAuthoringEditorBasicSchemaV1.parse({
    draftId: context.row.draftId,
    revision: context.row.revision,
    ...basic,
    updatedAt: context.row.draftUpdatedAt.toISOString(),
  }));
}

function readEditorRelations(context: LoadedDraftContext) {
  const relations = {
    dependencies: context.draft.dependencies,
    conflicts: context.draft.conflicts,
  };
  requireSectionBytes('relations', relations, WORKSHOP_EDITOR_RELATIONS_MAX_BYTES);
  return boundedResponse('relations', workshopAuthoringEditorRelationsSchemaV1.parse({
    draftId: context.row.draftId,
    revision: context.row.revision,
    ...relations,
  }));
}

function readEntryList(context: LoadedDraftContext) {
  return boundedResponse('entry list', workshopAuthoringEntryListSchemaV1.parse({
    draftId: context.row.draftId,
    revision: context.row.revision,
    entries: orderedEntries(context.draft),
  }));
}

function readEntry(context: LoadedDraftContext, rawEntryId: string) {
  const entryId = entryIdSchema.parse(rawEntryId);
  const entry = context.draft.entries[entryId];
  if (!entry) return null;
  requireSectionBytes('entry', entry, WORKSHOP_EDITOR_ENTRY_MAX_BYTES);
  return boundedResponse('entry', workshopAuthoringEntryReadModelSchemaV1.parse({
    draftId: context.row.draftId,
    revision: context.row.revision,
    entryId,
    entry,
  }));
}

function readReadme(context: LoadedDraftContext) {
  const byteLength = context.draft.readme === null
    ? 0
    : requireTextBytes(
        'README',
        context.draft.readme,
        WORKSHOP_EDITOR_README_MAX_BYTES,
      );
  return boundedResponse('README', workshopAuthoringReadmeReadModelSchemaV1.parse({
    draftId: context.row.draftId,
    revision: context.row.revision,
    readme: context.draft.readme,
    byteLength,
  }));
}

function readStyleList(context: LoadedDraftContext) {
  return boundedResponse('style list', workshopAuthoringStyleListSchemaV1.parse({
    draftId: context.row.draftId,
    revision: context.row.revision,
    styles: context.draft.ordering.styleOrder.map((path, order) => {
      const content = context.draft.styles[path];
      if (content === undefined) {
        return integrityFailure('Workshop style ordering references a missing file');
      }
      return { path, order, byteLength: Buffer.byteLength(content, 'utf8') };
    }),
  }));
}

function readStyle(context: LoadedDraftContext, rawPath: string) {
  const path = draftStylePathSchemaV1.parse(rawPath);
  const content = context.draft.styles[path];
  if (content === undefined) return null;
  const byteLength = requireTextBytes(
    'CSS file',
    content,
    WORKSHOP_EDITOR_STYLE_MAX_BYTES,
  );
  return boundedResponse('CSS file', workshopAuthoringStyleReadModelSchemaV1.parse({
    draftId: context.row.draftId,
    revision: context.row.revision,
    path,
    content,
    byteLength,
  }));
}

async function loadContextSection(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
) {
  return loadDraftContext(transaction, actor, draftId);
}

async function loadAssetDescriptors(
  transaction: WorkshopDatabaseTransaction,
  context: LoadedDraftContext,
): Promise<readonly WorkshopAuthoringAssetDescriptorV1[]> {
  const { row, draft } = context;
  const assets = Object.entries(draft.assets);
  if (assets.length === 0) return [];

  const privateObjectIds = assets.flatMap(([, asset]) => (
    asset.source.kind === 'draft_private' ? [asset.source.privateObjectId] : []
  ));
  const assetUuids = assets.map(([assetId]) => assetId.slice('asset_'.length));
  const releaseIds = new Set<string>();
  if (row.workItemReleaseId) releaseIds.add(row.workItemReleaseId);
  assets.forEach(([, asset]) => {
    if (asset.source.kind === 'inherited_release') releaseIds.add(asset.source.releaseId);
  });

  const privateRows = privateObjectIds.length === 0 ? [] : await transaction.select({
    privateObjectId: workshopPrivateImageObjects.privateObjectId,
    packageRecordId: workshopPrivateImageObjects.packageRecordId,
    state: workshopPrivateImageObjects.state,
    blobId: workshopPrivateImageObjects.blobId,
    mimeType: workshopPrivateImageObjects.mimeType,
    width: workshopPrivateImageObjects.width,
    height: workshopPrivateImageObjects.height,
    byteLength: workshopPrivateImageObjects.byteLength,
    draftAssetId: workshopDraftPrivateImageReferences.assetId,
    submissionAssetId: workshopSubmissionPrivateImageReferences.assetId,
  }).from(workshopPrivateImageObjects).leftJoin(
    workshopDraftPrivateImageReferences,
    and(
      eq(
        workshopDraftPrivateImageReferences.privateObjectId,
        workshopPrivateImageObjects.privateObjectId,
      ),
      eq(workshopDraftPrivateImageReferences.draftId, row.draftId),
    ),
  ).leftJoin(
    workshopSubmissionPrivateImageReferences,
    and(
      eq(
        workshopSubmissionPrivateImageReferences.privateObjectId,
        workshopPrivateImageObjects.privateObjectId,
      ),
      row.submissionId
        ? eq(workshopSubmissionPrivateImageReferences.submissionId, row.submissionId)
        : sql`false`,
    ),
  ).where(inArray(workshopPrivateImageObjects.privateObjectId, privateObjectIds));

  const releaseRows = releaseIds.size === 0 ? [] : await transaction.select({
    releaseId: workshopPackageReleaseAssetLineage.releaseId,
    packageRecordId: workshopPackageReleaseAssetLineage.packageRecordId,
    assetId: workshopPackageReleaseAssetLineage.assetId,
    label: workshopPackageReleaseAssetLineage.label,
    virtualPath: workshopPackageReleaseAssetLineage.virtualPath,
    blobId: workshopPackageReleaseAssetLineage.blobId,
    mimeType: workshopPackageReleaseAssetLineage.mimeType,
    width: workshopPackageReleaseAssetLineage.width,
    height: workshopPackageReleaseAssetLineage.height,
    byteLength: workshopPackageReleaseAssetLineage.byteLength,
  }).from(workshopPackageReleaseAssetLineage).where(and(
    inArray(workshopPackageReleaseAssetLineage.releaseId, [...releaseIds]),
    inArray(workshopPackageReleaseAssetLineage.assetId, assetUuids),
  ));

  const privateById = new Map(privateRows.map((candidate) => [
    candidate.privateObjectId,
    candidate,
  ]));
  const releaseByAddress = new Map(releaseRows.map((candidate) => [
    `${candidate.releaseId}:${candidate.assetId}`,
    candidate,
  ]));

  return assets.map(([assetId, asset]) => {
    const assetUuid = assetId.slice('asset_'.length);
    const published = row.workItemReleaseId
      ? releaseByAddress.get(`${row.workItemReleaseId}:${assetUuid}`)
      : undefined;
    if (published) {
      if (
        row.workflowStatus !== 'published'
        || published.packageRecordId !== row.packageRecordId
        || published.label !== asset.label
        || published.virtualPath !== asset.path
        || published.blobId !== asset.blobId
        || published.mimeType !== 'image/webp'
      ) {
        return integrityFailure('Published Workshop asset does not match its Draft identity');
      }
      return {
        assetId,
        label: asset.label,
        path: asset.path,
        source: 'published_release' as const,
        mimeType: 'image/webp' as const,
        width: published.width,
        height: published.height,
        byteLength: published.byteLength,
        previewTarget: {
          kind: 'draft_asset' as const,
          draftId: row.draftId,
          assetId,
          contentVersion: workshopDraftAssetContentVersion(asset.blobId),
        },
      };
    }

    if (asset.source.kind === 'inherited_release') {
      const inherited = releaseByAddress.get(`${asset.source.releaseId}:${assetUuid}`);
      if (
        asset.source.releaseId !== row.baseReleaseId
        || !inherited
        || inherited.packageRecordId !== row.packageRecordId
        || inherited.blobId !== asset.blobId
        || inherited.mimeType !== 'image/webp'
      ) {
        return integrityFailure('Inherited Workshop asset does not match its release source');
      }
      return {
        assetId,
        label: asset.label,
        path: asset.path,
        source: 'inherited_release' as const,
        mimeType: 'image/webp' as const,
        width: inherited.width,
        height: inherited.height,
        byteLength: inherited.byteLength,
        previewTarget: {
          kind: 'draft_asset' as const,
          draftId: row.draftId,
          assetId,
          contentVersion: workshopDraftAssetContentVersion(asset.blobId),
        },
      };
    }

    const privateObject = privateById.get(asset.source.privateObjectId);
    if (
      !privateObject
      || privateObject.packageRecordId !== row.packageRecordId
      || privateObject.state !== 'active'
      || privateObject.blobId !== asset.blobId
      || privateObject.mimeType !== 'image/webp'
      || (
        privateObject.draftAssetId !== assetUuid
        && privateObject.submissionAssetId !== assetUuid
      )
    ) {
      return integrityFailure('Private Workshop asset does not match its persisted reference');
    }
    return {
      assetId,
      label: asset.label,
      path: asset.path,
      source: 'draft_private' as const,
      mimeType: 'image/webp' as const,
      width: privateObject.width,
      height: privateObject.height,
      byteLength: privateObject.byteLength,
      previewTarget: {
        kind: 'draft_asset' as const,
        draftId: row.draftId,
        assetId,
        contentVersion: workshopDraftAssetContentVersion(asset.blobId),
      },
    };
  }).sort((left, right) => left.path.localeCompare(right.path));
}

async function readAssets(
  transaction: WorkshopDatabaseTransaction,
  context: LoadedDraftContext,
) {
  return boundedResponse('assets', workshopAuthoringAssetsReadModelSchemaV1.parse({
    draftId: context.row.draftId,
    revision: context.row.revision,
    assets: await loadAssetDescriptors(transaction, context),
  }));
}

export type CreateDrizzleWorkshopAuthoringReadModelOptions = Readonly<{
  validationCatalog?: WorkshopValidationCatalogPort<WorkshopDatabaseTransaction>;
}>;

export function createDrizzleWorkshopAuthoringReadModel(
  options: CreateDrizzleWorkshopAuthoringReadModelOptions = {},
):
WorkshopAuthoringReadModel<WorkshopDatabaseTransaction> {
  const validationCatalog = options.validationCatalog
    ?? createDrizzleWorkshopValidationCatalogPort();
  const readModel: WorkshopAuthoringReadModel<WorkshopDatabaseTransaction> = {
    readDashboard,

    async readEditorShell(transaction, actor, draftId) {
      const context = await loadEditorContext(
        transaction,
        actor,
        draftId,
        validationCatalog,
      );
      return context ? readEditorShell(context) : null;
    },

    async readEditorPageBundle(transaction, actor, draftId) {
      const context = await loadEditorContext(
        transaction,
        actor,
        draftId,
        validationCatalog,
      );
      if (!context) return null;
      return Object.freeze({
        editor: readEditorShell(context),
        assets: await readAssets(transaction, context),
        getBasic: () => readEditorBasic(context),
        getRelations: () => readEditorRelations(context),
        getEntryList: () => readEntryList(context),
        getEntry: (entryId: string) => readEntry(context, entryId),
        getReadme: () => readReadme(context),
        getStyleList: () => readStyleList(context),
        getStyle: (path: string) => readStyle(context, path),
      });
    },

    async readEditorBasic(transaction, actor, draftId) {
      const context = await loadContextSection(transaction, actor, draftId);
      if (!context) return null;
      return readEditorBasic(context);
    },

    async readEditorRelations(transaction, actor, draftId) {
      const context = await loadContextSection(transaction, actor, draftId);
      if (!context) return null;
      return readEditorRelations(context);
    },

    async readEntryList(transaction, actor, draftId) {
      const context = await loadContextSection(transaction, actor, draftId);
      if (!context) return null;
      return readEntryList(context);
    },

    async readEntry(transaction, actor, address) {
      const context = await loadContextSection(transaction, actor, address.draftId);
      if (!context) return null;
      return readEntry(context, address.entryId);
    },

    async readReadme(transaction, actor, draftId) {
      const context = await loadContextSection(transaction, actor, draftId);
      if (!context) return null;
      return readReadme(context);
    },

    async readStyleList(transaction, actor, draftId) {
      const context = await loadContextSection(transaction, actor, draftId);
      if (!context) return null;
      return readStyleList(context);
    },

    async readStyle(transaction, actor, address) {
      const context = await loadContextSection(transaction, actor, address.draftId);
      if (!context) return null;
      return readStyle(context, address.path);
    },

    async readAssets(transaction, actor, draftId) {
      const context = await loadContextSection(transaction, actor, draftId);
      if (!context) return null;
      return readAssets(transaction, context);
    },

    async readValidationFindings(transaction, actor, address) {
      if (!Number.isSafeInteger(address.offset) || address.offset < 0) return null;
      const context = await loadEditorContext(
        transaction,
        actor,
        address.draftId,
        validationCatalog,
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
      return boundedResponse(
        'validation findings',
        workshopAuthoringValidationFindingsPageSchemaV1.parse({
          validationRunId: report.validationRunId,
          findings,
          total: report.findings.length,
          nextOffset,
        }),
      );
    },
  };
  return Object.freeze(readModel);
}
