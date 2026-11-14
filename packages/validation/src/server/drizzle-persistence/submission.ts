import 'server-only';

import { insertFrozenEntryContentReferences } from '@daoyuan/assets/server/drizzle-entry-content-references';
import { collectDraftEntryContentSources } from '@daoyuan/domain/mod-content/draft';

import { transitionDisposablePrivateImageToPendingDelete } from '@daoyuan/assets/server/private-image-gc-transition';
import { scheduleAssetGcCleanup } from '@daoyuan/database/workshop/cleanup-outbox';
import {
  hasWorkshopPackageMutationCapability,
  WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES,
} from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/workshop-governance/identity/server';
import { compareBinaryText } from '@daoyuan/domain/resolution';
import {
  submittedVersionSchemaV1,
  validationExecutionReportMatchesLineage,
  type SubmittedVersionV1,
  type ValidationExecutionReportDataV1,
} from '@daoyuan/validation/domain';
import {
  type ValidationAssetSourceV1,
  type StoredValidationSnapshotData,
} from '@daoyuan/domain/submission/validation-snapshot';
import {
  workshopAuthoringDrafts,
  workshopDraftPrivateImageReferences,
  workshopPackageVersionWorkflows,
  workshopPackages,
  workshopPrivateImageObjects,
  workshopProfileUsage,
  workshopSubmissionPrivateImageReferences,
  workshopSubmissions,
  workshopValidationRuns,
  workshopValidationSnapshotPrivateImageSources,
  workshopValidationSnapshots,
  workshopUnpublishedQuotaAllocations,
} from '@daoyuan/database/workshop/schema';
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
  sql,
} from 'drizzle-orm';
import { v7 as uuidV7 } from 'uuid';

import {
  assertValidationSnapshotIdentityMatchesRow,
  decodeValidationExecutionReport,
  decodeValidationSnapshotIdentity,
  encodeSubmissionReviewQueueSummary,
  validationSnapshotIdentitySelection,
  type ValidationSnapshotIdentity,
} from '../canonical';
import { loadInheritedReleaseValidationProjection } from '../drizzle-inherited-release-source';
import type {
  BeginValidationSubmissionRecord,
  BeginValidationSubmissionResult,
  EncodedSubmissionContent,
  LoadValidationSubmissionCandidateRecord,
  LockedSubmissionTarget,
  PromoteValidationSubmissionRecord,
  PromotedValidationSubmission,
  ValidationPersistenceResult,
  ValidationSubmissionCandidate,
} from '../persistence';
import {
  encodeValidatedSnapshotSubmissionCandidate,
} from '../submission-projection';
import {
  decodeSnapshotRow,
  exactCanonicalValue,
  failure,
  success,
  verifyEncodedSubmissionContent,
  verifySubmissionCandidateProjection,
  type DrizzleWorkshopValidationPersistenceOptions,
} from './shared';
function validationReportMatchesPersistedCounts(
  report: ValidationExecutionReportDataV1,
  counts: Readonly<{
    errorCount: number | null;
    warningCount: number | null;
    infoCount: number | null;
  }>,
): boolean {
  return report.status === 'completed'
    ? report.summary.errorCount === counts.errorCount
      && report.summary.warningCount === counts.warningCount
      && report.summary.infoCount === counts.infoCount
    : counts.errorCount === null
      && counts.warningCount === null
      && counts.infoCount === null;
}

async function lockUsageLedgers(
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
  requiredProfileIds: readonly string[],
): Promise<readonly Readonly<{
  profileId: string;
  unpublishedContentBytes: number;
}>[] | null> {
  const objectOwners = await transaction.selectDistinct({
    profileId: workshopPrivateImageObjects.ownerProfileId,
  }).from(workshopPrivateImageObjects).where(eq(
    workshopPrivateImageObjects.packageRecordId,
    packageRecordId,
  ));
  const profileIds = [...new Set([
    ...requiredProfileIds,
    ...objectOwners.map(({ profileId }) => profileId),
  ])].sort(compareBinaryText);
  if (profileIds.length === 0) return Object.freeze([]);
  const usages = await transaction.select({
    profileId: workshopProfileUsage.profileId,
    unpublishedContentBytes: workshopProfileUsage.unpublishedContentBytes,
  }).from(workshopProfileUsage).where(inArray(
    workshopProfileUsage.profileId,
    profileIds,
  )).orderBy(asc(workshopProfileUsage.profileId)).for('update');
  if (
    usages.length !== profileIds.length
    || usages.some((usage, index) => usage.profileId !== profileIds[index])
  ) {
    return null;
  }
  return Object.freeze(usages);
}

type SubmissionRow = typeof workshopSubmissions.$inferSelect;

async function projectSubmittedVersion(
  transaction: WorkshopDatabaseTransaction,
  row: SubmissionRow,
  changed: boolean,
): Promise<SubmittedVersionV1 | null> {
  const [snapshot] = await transaction.select({
    ...validationSnapshotIdentitySelection,
    snapshotHash: workshopValidationSnapshots.snapshotHash,
    packageRecordId: workshopValidationSnapshots.packageRecordId,
    workItemId: workshopValidationSnapshots.workItemId,
    draftId: workshopValidationSnapshots.draftId,
    revision: workshopValidationSnapshots.revision,
    sourceDraftHash: workshopValidationSnapshots.sourceDraftHash,
    rulesetVersion: workshopValidationRuns.rulesetVersion,
    reportHash: workshopValidationRuns.reportHash,
  }).from(workshopValidationRuns).innerJoin(
    workshopValidationSnapshots,
    eq(workshopValidationSnapshots.snapshotId, workshopValidationRuns.snapshotId),
  ).where(eq(workshopValidationRuns.validationRunId, row.validationRunId));
  if (!snapshot) return null;
  try {
    const identity = decodeValidationSnapshotIdentity(snapshot);
    assertValidationSnapshotIdentityMatchesRow(identity, snapshot);
    return submittedVersionSchemaV1.parse({
      submissionId: row.submissionId,
      packageRecordId: row.packageRecordId,
      packageId: row.packageId,
      workItemId: row.workItemId,
      draftId: snapshot.draftId,
      revision: snapshot.revision,
      validationRunId: row.validationRunId,
      snapshotHash: snapshot.snapshotHash,
      catalogHash: identity.catalogHash,
      rulesetVersion: snapshot.rulesetVersion,
      reportHash: snapshot.reportHash,
      contentHash: row.contentHash,
      version: row.version,
      workItemStatus: 'awaiting_review',
      submittedAt: row.submittedAt.toISOString(),
      changed,
    });
  } catch {
    return null;
  }
}

function sameTarget(
  target: LockedSubmissionTarget,
  current: Readonly<{
    packageRecordId: string;
    packageId: string;
    workItemId: string;
    draftId: string;
    revision: number;
    contentHash: string;
    payloadBytes: number;
  }>,
): boolean {
  return target.packageRecordId === current.packageRecordId
    && target.packageId === current.packageId
    && target.workItemId === current.workItemId
    && target.draftId === current.draftId
    && target.revision === current.revision
    && target.sourceDraftHash === current.contentHash
    && target.sourceDraftPayloadBytes === current.payloadBytes;
}

export async function beginSubmission(
  transaction: WorkshopDatabaseTransaction,
  record: BeginValidationSubmissionRecord,
): Promise<ValidationPersistenceResult<BeginValidationSubmissionResult>> {
  const [lookup] = await transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    workItemId: workshopPackageVersionWorkflows.workItemId,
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
  ).where(eq(workshopAuthoringDrafts.draftId, record.draftId));
  if (!lookup) return failure('DRAFT_NOT_FOUND');

  const [packageRow] = await transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    packageId: workshopPackages.packageId,
    packageType: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
  }).from(workshopPackages).where(and(
    eq(workshopPackages.packageRecordId, lookup.packageRecordId),
    isNull(workshopPackages.deletedAt),
  )).for('update');
  if (
    !packageRow?.packageId
    || !hasWorkshopPackageMutationCapability(
      record.actor,
      packageRow.packageType,
      packageRow.ownerProfileId,
      'submit_owned_mod',
    )
  ) {
    return failure('DRAFT_NOT_FOUND');
  }

  const usageLedgers = await lockUsageLedgers(
    transaction,
    packageRow.packageRecordId,
    packageRow.packageType === 'mod' && packageRow.ownerProfileId !== null
      ? [packageRow.ownerProfileId]
      : [],
  );
  if (usageLedgers === null) return failure('SUBMISSION_CONFLICT');

  const [workflow] = await transaction.select({
    workItemId: workshopPackageVersionWorkflows.workItemId,
    status: workshopPackageVersionWorkflows.status,
    baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
  }).from(workshopPackageVersionWorkflows).where(and(
    eq(workshopPackageVersionWorkflows.workItemId, lookup.workItemId),
    eq(
      workshopPackageVersionWorkflows.packageRecordId,
      packageRow.packageRecordId,
    ),
  )).for('update');
  if (!workflow) return failure('DRAFT_NOT_FOUND');
  const [draft] = await transaction.select({
    revision: workshopAuthoringDrafts.revision,
    contentHash: workshopAuthoringDrafts.contentHash,
    payloadBytes: workshopAuthoringDrafts.payloadBytes,
    frozenAt: workshopAuthoringDrafts.frozenAt,
  }).from(workshopAuthoringDrafts).where(and(
    eq(workshopAuthoringDrafts.draftId, record.draftId),
    eq(workshopAuthoringDrafts.workItemId, workflow.workItemId),
  )).for('update');
  if (!draft) return failure('DRAFT_NOT_FOUND');
  if (draft.revision !== record.expectedRevision) {
    return failure('DRAFT_REVISION_CONFLICT');
  }

  const [existingSubmission] = await transaction.select().from(
    workshopSubmissions,
  ).where(eq(workshopSubmissions.workItemId, workflow.workItemId));
  if (existingSubmission) {
    const replay = await projectSubmittedVersion(
      transaction,
      existingSubmission,
      false,
    );
    return workflow.status === 'awaiting_review'
      && draft.frozenAt !== null
      && replay !== null
      ? success({ kind: 'replay' as const, submission: replay })
      : failure('SUBMISSION_CONFLICT');
  }
  if (workflow.status !== 'draft' || draft.frozenAt !== null) {
    return failure('DRAFT_NOT_EDITABLE');
  }

  const target: LockedSubmissionTarget = Object.freeze({
    actor: record.actor,
    packageRecordId: packageRow.packageRecordId,
    packageId: packageRow.packageId,
    packageType: packageRow.packageType,
    ownerProfileId: packageRow.ownerProfileId,
    workItemId: workflow.workItemId,
    draftId: record.draftId,
    revision: draft.revision,
    sourceDraftHash: draft.contentHash,
    sourceDraftPayloadBytes: draft.payloadBytes,
    prelockedUsageProfileIds: usageLedgers.map(({ profileId }) => profileId),
  });
  const value: BeginValidationSubmissionResult = {
    kind: 'locked',
    target,
  };
  return success(value);
}

export async function loadSubmissionCandidate(
  transaction: WorkshopDatabaseTransaction,
  record: LoadValidationSubmissionCandidateRecord,
): Promise<ValidationPersistenceResult<ValidationSubmissionCandidate>> {
  // Scan identity scalars; only the chosen run's report and envelopes are read.
  const scanned = await transaction.select({
    ...validationSnapshotIdentitySelection,
    validationRunId: workshopValidationRuns.validationRunId,
    status: workshopValidationRuns.status,
    snapshotHash: workshopValidationSnapshots.snapshotHash,
    packageRecordId: workshopValidationSnapshots.packageRecordId,
    workItemId: workshopValidationSnapshots.workItemId,
    draftId: workshopValidationSnapshots.draftId,
    revision: workshopValidationSnapshots.revision,
    sourceDraftHash: workshopValidationSnapshots.sourceDraftHash,
  }).from(workshopValidationRuns).innerJoin(
    workshopValidationSnapshots,
    eq(
      workshopValidationSnapshots.snapshotId,
      workshopValidationRuns.snapshotId,
    ),
  ).where(and(
    eq(workshopValidationSnapshots.draftId, record.target.draftId),
    eq(workshopValidationSnapshots.revision, record.target.revision),
    eq(
      workshopValidationSnapshots.sourceDraftHash,
      record.target.sourceDraftHash,
    ),
    eq(
      workshopValidationRuns.rulesetVersion,
      record.registry.rulesetVersion,
    ),
  )).orderBy(desc(workshopValidationRuns.createdAt));

  let chosen: (typeof scanned)[number] | undefined;
  for (const row of scanned) {
    let identity: ValidationSnapshotIdentity;
    try {
      identity = decodeValidationSnapshotIdentity(row);
      assertValidationSnapshotIdentityMatchesRow(identity, row);
    } catch (cause) {
      return failure('VALIDATION_INFRASTRUCTURE_FAILED', undefined, cause);
    }
    if (identity.catalogHash !== record.catalogHash) continue;
    chosen = row;
    break;
  }
  if (chosen === undefined || chosen.status !== 'completed') {
    return failure('VALIDATION_RUN_STALE');
  }

  const [candidateRow] = await transaction.select({
    run: workshopValidationRuns,
    snapshotEnvelope: workshopValidationSnapshots.contentEnvelope,
    snapshotPayloadBytes: workshopValidationSnapshots.payloadBytes,
    snapshotHash: workshopValidationSnapshots.snapshotHash,
    snapshotPackageRecordId: workshopValidationSnapshots.packageRecordId,
    snapshotWorkItemId: workshopValidationSnapshots.workItemId,
    snapshotDraftId: workshopValidationSnapshots.draftId,
    snapshotRevision: workshopValidationSnapshots.revision,
    snapshotSourceDraftHash: workshopValidationSnapshots.sourceDraftHash,
  }).from(workshopValidationRuns).innerJoin(
    workshopValidationSnapshots,
    eq(
      workshopValidationSnapshots.snapshotId,
      workshopValidationRuns.snapshotId,
    ),
  ).where(eq(workshopValidationRuns.validationRunId, chosen.validationRunId));
  // The chosen run was removed between the scan and this read.
  if (!candidateRow) return failure('VALIDATION_RUN_STALE');
  return settleCandidate(record, candidateRow);
}

type SubmissionCandidateRow = Readonly<{
  run: typeof workshopValidationRuns.$inferSelect;
  snapshotEnvelope: unknown;
  snapshotPayloadBytes: number;
  snapshotHash: string;
  snapshotPackageRecordId: string;
  snapshotWorkItemId: string;
  snapshotDraftId: string;
  snapshotRevision: number;
  snapshotSourceDraftHash: string;
}>;

function settleCandidate(
  record: LoadValidationSubmissionCandidateRecord,
  candidateRow: SubmissionCandidateRow,
): ValidationPersistenceResult<ValidationSubmissionCandidate> {
  const run = candidateRow.run;
  let snapshot: StoredValidationSnapshotData;
  try {
    snapshot = decodeSnapshotRow({
      contentEnvelope: candidateRow.snapshotEnvelope,
      payloadBytes: candidateRow.snapshotPayloadBytes,
      snapshotHash: candidateRow.snapshotHash,
      packageRecordId: candidateRow.snapshotPackageRecordId,
      workItemId: candidateRow.snapshotWorkItemId,
      draftId: candidateRow.snapshotDraftId,
      revision: candidateRow.snapshotRevision,
      sourceDraftHash: candidateRow.snapshotSourceDraftHash,
    });
  } catch (cause) {
    return failure('VALIDATION_INFRASTRUCTURE_FAILED', undefined, cause);
  }
  if (
    snapshot.sourceDraftHash !== record.target.sourceDraftHash
    || snapshot.catalogHash !== record.catalogHash
  ) {
    return failure('VALIDATION_RUN_STALE');
  }
  if (run.status !== 'completed' || run.reportEnvelope === null) {
    return failure('VALIDATION_RUN_STALE');
  }
  let report: ValidationExecutionReportDataV1;
  try {
    if (run.reportHash === null) {
      return failure('VALIDATION_INFRASTRUCTURE_FAILED');
    }
    report = decodeValidationExecutionReport(
      run.reportEnvelope,
      run.reportHash,
    ).envelope.data;
  } catch (cause) {
    return failure('VALIDATION_INFRASTRUCTURE_FAILED', undefined, cause);
  }
  if (
    report.status !== 'completed'
    || !validationExecutionReportMatchesLineage(report, {
      validationRunId: run.validationRunId,
      snapshotId: run.snapshotId,
      draftId: snapshot.draftId,
      revision: snapshot.revision,
      sourceDraftHash: snapshot.sourceDraftHash,
      snapshotHash: candidateRow.snapshotHash,
      catalogHash: snapshot.catalogHash,
      rulesetVersion: run.rulesetVersion,
    })
    || !validationReportMatchesPersistedCounts(report, run)
  ) {
    return failure('VALIDATION_INFRASTRUCTURE_FAILED');
  }
  if (report.summary.gate !== 'passed') return failure('VALIDATION_BLOCKED');
  if (
    run.submissionCandidateEnvelope === null
    || run.submissionContentHash === null
    || run.submissionPayloadBytes === null
  ) {
    return failure('VALIDATION_INFRASTRUCTURE_FAILED');
  }
  const projection = encodeValidatedSnapshotSubmissionCandidate({
    validationRunId: run.validationRunId,
    snapshotId: run.snapshotId,
    snapshotHash: candidateRow.snapshotHash,
    rulesetVersion: run.rulesetVersion,
    snapshot,
    report,
  });
  if (!projection.success) {
    return failure('VALIDATION_INFRASTRUCTURE_FAILED');
  }
  const content: EncodedSubmissionContent = Object.freeze({
    envelope: run.submissionCandidateEnvelope,
    contentHash: run.submissionContentHash,
    payloadBytes: run.submissionPayloadBytes,
    assetIds: projection.assetIds,
  });
  if (verifySubmissionCandidateProjection(content, projection) === null) {
    return failure('VALIDATION_INFRASTRUCTURE_FAILED');
  }
  const value: ValidationSubmissionCandidate = Object.freeze({
    target: record.target,
    validationRunId: run.validationRunId,
    snapshotId: run.snapshotId,
    snapshotHash: candidateRow.snapshotHash,
    snapshot,
    rulesetVersion: run.rulesetVersion,
    reportHash: run.reportHash,
    report,
    content,
  });
  return success(value);
}

export async function promoteSubmission(
  options: DrizzleWorkshopValidationPersistenceOptions,
  transaction: WorkshopDatabaseTransaction,
  record: PromoteValidationSubmissionRecord,
): Promise<ValidationPersistenceResult<PromotedValidationSubmission>> {
  if (
    record.actor.profileId !== record.target.actor.profileId
    || record.candidate.target !== record.target
    || !sameTarget(record.target, {
      packageRecordId: record.candidate.snapshot.packageRecordId,
      packageId: record.candidate.snapshot.packageId,
      workItemId: record.candidate.snapshot.workItemId,
      draftId: record.candidate.snapshot.draftId,
      revision: record.candidate.snapshot.revision,
      contentHash: record.candidate.snapshot.sourceDraftHash,
      payloadBytes: record.target.sourceDraftPayloadBytes,
    })
  ) {
    return failure('SUBMISSION_CONFLICT');
  }
  const verifiedContent = verifyEncodedSubmissionContent(record.content);
  if (
    !verifiedContent
    || !exactCanonicalValue(record.content, record.candidate.content)
  ) {
    return failure('SUBMISSION_CONFLICT');
  }

  const [packageRow] = await transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    packageId: workshopPackages.packageId,
    packageType: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
  }).from(workshopPackages).where(and(
    eq(workshopPackages.packageRecordId, record.target.packageRecordId),
    isNull(workshopPackages.deletedAt),
  )).for('update');
  if (
    !packageRow?.packageId
    || packageRow.packageId !== record.target.packageId
    || packageRow.packageType !== record.target.packageType
    || packageRow.ownerProfileId !== record.target.ownerProfileId
    || !hasWorkshopPackageMutationCapability(
      record.actor,
      packageRow.packageType,
      packageRow.ownerProfileId,
      'submit_owned_mod',
    )
  ) {
    return failure('DRAFT_NOT_FOUND');
  }

  const usageLedgers = await lockUsageLedgers(
    transaction,
    packageRow.packageRecordId,
    packageRow.packageType === 'mod' && packageRow.ownerProfileId !== null
      ? [packageRow.ownerProfileId]
      : [],
  );
  if (
    usageLedgers === null
    || usageLedgers.length !== record.target.prelockedUsageProfileIds.length
    || usageLedgers.some(
      ({ profileId }, index) => profileId !== record.target.prelockedUsageProfileIds[index],
    )
  ) {
    return failure('SUBMISSION_CONFLICT');
  }

  const [workflow] = await transaction.select({
    workItemId: workshopPackageVersionWorkflows.workItemId,
    status: workshopPackageVersionWorkflows.status,
    baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
  }).from(workshopPackageVersionWorkflows).where(and(
    eq(
      workshopPackageVersionWorkflows.workItemId,
      record.target.workItemId,
    ),
    eq(
      workshopPackageVersionWorkflows.packageRecordId,
      packageRow.packageRecordId,
    ),
  )).for('update');
  const [draft] = await transaction.select({
    revision: workshopAuthoringDrafts.revision,
    contentHash: workshopAuthoringDrafts.contentHash,
    payloadBytes: workshopAuthoringDrafts.payloadBytes,
    frozenAt: workshopAuthoringDrafts.frozenAt,
  }).from(workshopAuthoringDrafts).where(and(
    eq(workshopAuthoringDrafts.draftId, record.target.draftId),
    eq(workshopAuthoringDrafts.workItemId, record.target.workItemId),
  )).for('update');
  const [allocation] = await transaction.select({
    workItemId: workshopUnpublishedQuotaAllocations.workItemId,
    contentOwnerProfileId: workshopUnpublishedQuotaAllocations.contentOwnerProfileId,
    contentBytes: workshopUnpublishedQuotaAllocations.contentBytes,
  }).from(workshopUnpublishedQuotaAllocations).where(eq(
    workshopUnpublishedQuotaAllocations.packageRecordId,
    packageRow.packageRecordId,
  )).for('update');
  if (!workflow || !draft || !allocation) return failure('DRAFT_NOT_FOUND');

  const [existingSubmission] = await transaction.select().from(
    workshopSubmissions,
  ).where(eq(workshopSubmissions.workItemId, record.target.workItemId));
  if (existingSubmission) {
    const replay = await projectSubmittedVersion(
      transaction,
      existingSubmission,
      false,
    );
    return workflow.status === 'awaiting_review'
      && draft.frozenAt !== null
      && allocation.workItemId === workflow.workItemId
      && allocation.contentOwnerProfileId === (packageRow.packageType === 'mod'
        ? packageRow.ownerProfileId
        : null)
      && allocation.contentBytes === (packageRow.packageType === 'mod'
        ? record.content.payloadBytes
        : 0)
      && replay !== null
      ? success(Object.freeze({
          submission: replay,
          cleanupOutboxIds: Object.freeze([]),
        }))
      : failure('SUBMISSION_CONFLICT');
  }
  if (
    workflow.status !== 'draft'
    || allocation.workItemId !== workflow.workItemId
    || allocation.contentBytes !== (packageRow.packageType === 'mod'
      ? draft.payloadBytes
      : 0)
    || allocation.contentOwnerProfileId !== (packageRow.packageType === 'mod'
      ? packageRow.ownerProfileId
      : null)
    || workflow.baseReleaseId
      !== (record.candidate.snapshot.baseRelease?.releaseId ?? null)
    || draft.frozenAt !== null
    || !sameTarget(record.target, {
      packageRecordId: packageRow.packageRecordId,
      packageId: packageRow.packageId,
      workItemId: workflow.workItemId,
      draftId: record.target.draftId,
      revision: draft.revision,
      contentHash: draft.contentHash,
      payloadBytes: draft.payloadBytes,
    })
  ) {
    return failure('DRAFT_REVISION_CONFLICT');
  }

  const submissionContentBytes = packageRow.packageType === 'mod'
    ? record.content.payloadBytes
    : 0;
  if (packageRow.packageType === 'mod') {
    const contentUsage = usageLedgers.find(
      ({ profileId }) => profileId === packageRow.ownerProfileId,
    );
    if (!contentUsage) return failure('SUBMISSION_CONFLICT');
    const nextUnpublishedContentBytes = contentUsage.unpublishedContentBytes
      - allocation.contentBytes
      + submissionContentBytes;
    if (nextUnpublishedContentBytes < 0) {
      return failure('VALIDATION_INFRASTRUCTURE_FAILED');
    }
    if (nextUnpublishedContentBytes > WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES) {
      return failure('MUTABLE_DRAFT_QUOTA_EXCEEDED');
    }
  }

  const assetIds = record.content.assetIds;
  const privateAssetIds: string[] = [];
  const inheritedAssetSources: Record<string, ValidationAssetSourceV1> = {};
  for (const assetId of assetIds) {
    const frozenSource = record.candidate.snapshot.assetSources[assetId];
    const contentAsset = verifiedContent.content.assets[assetId];
    if (
      !frozenSource
      || !contentAsset
      || !exactCanonicalValue(contentAsset.source, frozenSource)
    ) {
      return failure('SOURCE_BINDING_INVALID');
    }
    if (frozenSource.kind === 'draft_private') {
      privateAssetIds.push(assetId);
    } else {
      inheritedAssetSources[assetId] = frozenSource;
    }
  }

  if (record.candidate.snapshot.baseRelease === null) {
    if (Object.keys(inheritedAssetSources).length > 0) {
      return failure('SOURCE_BINDING_INVALID');
    }
  } else {
    const inherited = await loadInheritedReleaseValidationProjection(
      transaction,
      {
        baseReleaseId: record.candidate.snapshot.baseRelease.releaseId,
        packageRecordId: packageRow.packageRecordId,
        packageId: packageRow.packageId,
        packageType: packageRow.packageType,
        blobEnvironment: options.blobEnvironment,
        draftAssets: record.candidate.snapshot.draft.data.assets,
        draftEntries: record.candidate.snapshot.draft.data.entries,
      },
      options.releaseAuthoringSnapshotDecoder,
    );
    if (
      !inherited
      || !exactCanonicalValue(
        inherited.baseRelease,
        record.candidate.snapshot.baseRelease,
      )
    ) {
      return failure('SOURCE_BINDING_INVALID');
    }
    const usedInheritedSources = Object.fromEntries(
      Object.keys(inheritedAssetSources).map((assetId) => [
        assetId,
        inherited.assetSources[assetId],
      ]),
    );
    if (!exactCanonicalValue(usedInheritedSources, inheritedAssetSources)) {
      return failure('SOURCE_BINDING_INVALID');
    }
  }

  const sourceRows = privateAssetIds.length === 0 ? [] : await transaction.select({
    snapshotId: workshopValidationSnapshotPrivateImageSources.snapshotId,
    packageRecordId: workshopValidationSnapshotPrivateImageSources.packageRecordId,
    assetId: workshopValidationSnapshotPrivateImageSources.assetId,
    privateObjectId: workshopValidationSnapshotPrivateImageSources.privateObjectId,
    blobId: workshopValidationSnapshotPrivateImageSources.blobId,
    environment: workshopPrivateImageObjects.environment,
    state: workshopPrivateImageObjects.state,
    ownerProfileId: workshopPrivateImageObjects.ownerProfileId,
    sha256: workshopPrivateImageObjects.sha256,
    mimeType: workshopPrivateImageObjects.mimeType,
    normalizerVersion: workshopPrivateImageObjects.normalizerVersion,
    width: workshopPrivateImageObjects.width,
    height: workshopPrivateImageObjects.height,
    byteLength: workshopPrivateImageObjects.byteLength,
    quotaReleasedAt: workshopPrivateImageObjects.quotaReleasedAt,
  }).from(workshopValidationSnapshotPrivateImageSources).innerJoin(
    workshopPrivateImageObjects,
    eq(
      workshopPrivateImageObjects.privateObjectId,
      workshopValidationSnapshotPrivateImageSources.privateObjectId,
    ),
  ).where(and(
    eq(
      workshopValidationSnapshotPrivateImageSources.snapshotId,
      record.candidate.snapshotId,
    ),
    inArray(
      workshopValidationSnapshotPrivateImageSources.assetId,
      privateAssetIds.map((assetId) => assetId.slice('asset_'.length)),
    ),
  )).orderBy(asc(workshopValidationSnapshotPrivateImageSources.assetId))
    .for('update', { of: workshopPrivateImageObjects });
  if (sourceRows.length !== privateAssetIds.length) {
    return failure('SOURCE_BINDING_INVALID');
  }
  const privateAssetIdSet = new Set(privateAssetIds);
  for (const sourceRow of sourceRows) {
    const assetId = `asset_${sourceRow.assetId}`;
    const asset = verifiedContent.content.assets[assetId];
    const frozenSource = record.candidate.snapshot.assetSources[assetId];
    if (
      !asset
      || asset.source.kind !== 'draft_private'
      || frozenSource?.kind !== 'draft_private'
      || !privateAssetIdSet.has(assetId)
      || asset.source.environment !== options.blobEnvironment
      || asset.source.privateObjectId !== sourceRow.privateObjectId
      || asset.blobId !== sourceRow.blobId
      || !exactCanonicalValue(asset.source, frozenSource)
      || sourceRow.environment !== options.blobEnvironment
      || sourceRow.state !== 'active'
      || sourceRow.sha256 !== frozenSource.sha256
      || sourceRow.mimeType !== frozenSource.mimeType
      || sourceRow.normalizerVersion !== frozenSource.normalizerVersion
      || sourceRow.width !== frozenSource.width
      || sourceRow.height !== frozenSource.height
      || sourceRow.byteLength !== frozenSource.byteLength
      || sourceRow.quotaReleasedAt !== null
      || sourceRow.packageRecordId !== packageRow.packageRecordId
      || (
        packageRow.packageType === 'mod'
        && sourceRow.ownerProfileId !== packageRow.ownerProfileId
      )
    ) {
      return failure('SOURCE_BINDING_INVALID');
    }
  }

  const [inserted] = await transaction.insert(workshopSubmissions).values({
    submissionId: record.submissionId,
    packageRecordId: packageRow.packageRecordId,
    packageId: packageRow.packageId,
    workItemId: record.target.workItemId,
    validationRunId: record.candidate.validationRunId,
    contentHash: record.content.contentHash,
    reviewQueueSummaryEnvelope: encodeSubmissionReviewQueueSummary(
      verifiedContent.content,
    ).envelope,
    version: verifiedContent.content.package.version,
    submittedByProfileId: record.actor.profileId,
  }).returning();
  if (!inserted) return failure('SUBMISSION_CONFLICT');
  // The submission retains its Regex/script resources under its own lifetime.
  await insertFrozenEntryContentReferences(
    transaction,
    { kind: 'submission', submissionId: inserted.submissionId },
    packageRow.packageRecordId,
    collectDraftEntryContentSources(verifiedContent.content),
  );

  const [updatedAllocation] = await transaction.update(
    workshopUnpublishedQuotaAllocations,
  ).set({
    contentBytes: submissionContentBytes,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(
      workshopUnpublishedQuotaAllocations.packageRecordId,
      packageRow.packageRecordId,
    ),
    eq(workshopUnpublishedQuotaAllocations.workItemId, workflow.workItemId),
  )).returning({
    packageRecordId: workshopUnpublishedQuotaAllocations.packageRecordId,
  });
  if (!updatedAllocation) return failure('SUBMISSION_CONFLICT');

  if (sourceRows.length > 0) {
    await transaction.insert(workshopSubmissionPrivateImageReferences).values(
      sourceRows.map((sourceRow) => ({
        submissionId: inserted.submissionId,
        assetId: sourceRow.assetId,
        privateObjectId: sourceRow.privateObjectId,
        blobId: sourceRow.blobId,
      })),
    );
  }
  const draftPrivateObjectIds = [...new Set((await transaction.select({
    privateObjectId: workshopPrivateImageObjects.privateObjectId,
  }).from(workshopDraftPrivateImageReferences).innerJoin(
    workshopPrivateImageObjects,
    eq(
      workshopPrivateImageObjects.privateObjectId,
      workshopDraftPrivateImageReferences.privateObjectId,
    ),
  ).where(eq(
    workshopDraftPrivateImageReferences.draftId,
    record.target.draftId,
  )).orderBy(asc(workshopPrivateImageObjects.privateObjectId))
    .for('update', { of: workshopPrivateImageObjects })).map(
    ({ privateObjectId }) => privateObjectId,
  ))];
  await transaction.delete(workshopDraftPrivateImageReferences).where(eq(
    workshopDraftPrivateImageReferences.draftId,
    record.target.draftId,
  ));
  const finalPrivateObjects = draftPrivateObjectIds.length === 0
    ? []
    : await transaction.select({
        privateObjectId: workshopPrivateImageObjects.privateObjectId,
        state: workshopPrivateImageObjects.state,
        referenceCount: workshopPrivateImageObjects.referenceCount,
        unreferencedAt: workshopPrivateImageObjects.unreferencedAt,
      }).from(workshopPrivateImageObjects).where(inArray(
        workshopPrivateImageObjects.privateObjectId,
        draftPrivateObjectIds,
      )).orderBy(asc(workshopPrivateImageObjects.privateObjectId))
        .for('update');
  const cleanupOutboxIds: string[] = [];
  for (const object of finalPrivateObjects) {
    if (
      object.state !== 'active'
      || object.referenceCount !== 0
      || object.unreferencedAt === null
    ) continue;
    const pendingDelete = await transitionDisposablePrivateImageToPendingDelete(
      transaction,
      object.privateObjectId,
      object.unreferencedAt,
    );
    if (!pendingDelete) {
      throw new Error('Submitted Draft private image could not enter GC');
    }
    const scheduled = await scheduleAssetGcCleanup(transaction, {
      outboxId: uuidV7(),
      privateObjectId: pendingDelete.privateObjectId,
      availableAt: pendingDelete.pendingDeleteAt,
    });
    if (scheduled.created) cleanupOutboxIds.push(scheduled.outboxId);
  }

  const [frozen] = await transaction.update(workshopAuthoringDrafts).set({
    frozenAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopAuthoringDrafts.draftId, record.target.draftId),
    eq(workshopAuthoringDrafts.revision, record.target.revision),
    eq(workshopAuthoringDrafts.contentHash, record.target.sourceDraftHash),
    isNull(workshopAuthoringDrafts.frozenAt),
  )).returning({ draftId: workshopAuthoringDrafts.draftId });
  if (!frozen) return failure('DRAFT_REVISION_CONFLICT');

  const [awaitingReview] = await transaction.update(
    workshopPackageVersionWorkflows,
  ).set({
    status: 'awaiting_review',
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(
      workshopPackageVersionWorkflows.workItemId,
      record.target.workItemId,
    ),
    eq(workshopPackageVersionWorkflows.status, 'draft'),
  )).returning({ workItemId: workshopPackageVersionWorkflows.workItemId });
  if (!awaitingReview) return failure('SUBMISSION_CONFLICT');

  const projected = await projectSubmittedVersion(transaction, inserted, true);
  return projected
    ? success(Object.freeze({
        submission: projected,
        cleanupOutboxIds: Object.freeze(cleanupOutboxIds),
      }))
    : failure('VALIDATION_INFRASTRUCTURE_FAILED');
}
