import { safeCanonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import 'server-only';

import { isCardOwner, workshopAssetUuid, workshopAssetId } from '@daoyuan/content/workshop-identity';

import { insertFrozenEntryContentReferences } from '@daoyuan/assets/server/drizzle-entry-content-references';
import { collectDraftEntryContentSources } from '@daoyuan/domain/mod-content/draft';

import {
  lockUsageLedgers,
  readPackageUsageProfileIds,
} from '@daoyuan/assets/server/drizzle-persistence-primitives';
import { enqueueDisposablePrivateObjectGc } from '@daoyuan/assets/server/private-image-gc-transition';
import {
  hasWorkshopPackageMutationCapability,
  unpublishedContentCharge,
  WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES,
} from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  submittedVersionSchemaV1,
  validationExecutionReportMatchesLineage,
  validationReportLineage,
  validationReportMatchesRunCounts,
  type SubmittedVersionV1,
  type ValidationExecutionReportDataV1,
} from '@daoyuan/validation/domain';
import {
  type ValidationAssetSourceV1,
  type StoredValidationSnapshotData,
} from '@daoyuan/domain/submission/validation-snapshot';
import {
  workshopPackageVersionWorkflows,
  workshopPrivateImageObjects,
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
  sql,
} from 'drizzle-orm';
import { v7 as uuidV7 } from 'uuid';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  decodeValidationExecutionReport,
  decodeValidationSnapshotIdentity,
  encodeSubmissionReviewQueueSummary,
  validationSnapshotEnvelopeIdentity,
  validationSnapshotLineageSelection,
  type ValidationSnapshotIdentity,
} from '../canonical';
import { loadInheritedReleaseValidationProjection } from '../drizzle-inherited-release-source';
import type {
  BeginValidationSubmissionRecord,
  BeginValidationSubmissionResult,
  LoadValidationSubmissionCandidateRecord,
  LockedSubmissionTarget,
  PromoteValidationSubmissionRecord,
  PromotedValidationSubmission,
  ValidationPersistenceResult,
  ValidationSubmissionCandidate,
} from '../persistence';
import { failure, success } from '../persistence-result';
import { encodeSubmissionCandidate } from '../submission-projection';
import {
  decodeSnapshotRow,
  verifySubmissionCandidateProjection,
  type DrizzleWorkshopValidationPersistenceOptions,
} from './shared';

function requiredUsageProfileIds(
  packageType: LockedSubmissionTarget['packageType'],
  ownerProfileId: string | null,
): readonly string[] {
  return packageType === 'mod' && ownerProfileId !== null ? [ownerProfileId] : [];
}

const lockPackageUsageLedgers = Effect.fn('validation.lock-usage-ledgers')(function* (
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
  requiredProfileIds: readonly string[],
): Effect.fn.Return<LockedSubmissionTarget['lockedUsageLedgers'] | null, unknown> {
  const profileIds = yield* readPackageUsageProfileIds(
    transaction,
    packageRecordId,
    requiredProfileIds,
  );
  const ledgers = yield* lockUsageLedgers(transaction, profileIds);
  return ledgers.size === profileIds.length ? Object.freeze([...ledgers.values()]) : null;
});

type SubmissionRow = typeof workshopSubmissions.$inferSelect;

const projectSubmittedVersion = Effect.fn('validation.project-submitted-version')(function* (
  transaction: WorkshopDatabaseTransaction,
  row: SubmissionRow,
  changed: boolean,
): Effect.fn.Return<ValidationPersistenceResult<SubmittedVersionV1>, unknown> {
  const [snapshot] = yield* awaitPort(transaction.select({
    envelopeIdentity: validationSnapshotEnvelopeIdentity,
    ...validationSnapshotLineageSelection,
    rulesetVersion: workshopValidationRuns.rulesetVersion,
    reportHash: workshopValidationRuns.reportHash,
  }).from(workshopValidationRuns).innerJoin(
    workshopValidationSnapshots,
    eq(workshopValidationSnapshots.snapshotId, workshopValidationRuns.snapshotId),
  ).where(eq(workshopValidationRuns.validationRunId, row.validationRunId)));
  if (!snapshot) return failure('VALIDATION_INFRASTRUCTURE_FAILED');
  try {
    const identity = decodeValidationSnapshotIdentity(snapshot.envelopeIdentity, snapshot);
    return success(submittedVersionSchemaV1.parse({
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
    }));
  } catch (cause) {
    return failure('VALIDATION_INFRASTRUCTURE_FAILED', cause);
  }
});

export const beginSubmission = Effect.fn('validation.begin-submission')(function* (
  { drafts }: DrizzleWorkshopValidationPersistenceOptions,
  transaction: WorkshopDatabaseTransaction,
  record: BeginValidationSubmissionRecord,
): Effect.fn.Return<ValidationPersistenceResult<BeginValidationSubmissionResult>, unknown> {
  const located = yield* awaitPort(drafts.locateDraft(transaction, record.draftId));
  if (!located) return failure('DRAFT_NOT_FOUND');
  const packageRow = yield* awaitPort(drafts.lockDraftPackage(transaction, located));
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

  const usageLedgers = yield* lockPackageUsageLedgers(
    transaction,
    packageRow.packageRecordId,
    requiredUsageProfileIds(packageRow.packageType, packageRow.ownerProfileId),
  );
  if (usageLedgers === null) return failure('SUBMISSION_CONFLICT');

  const locked = yield* awaitPort(drafts.lockDraftWorkItem(transaction, located, packageRow));
  if (!locked) return failure('DRAFT_NOT_FOUND');
  const { workflow, draft } = locked;
  if (draft.revision !== record.expectedRevision) {
    return failure('DRAFT_REVISION_CONFLICT');
  }

  const [existingSubmission] = yield* awaitPort(transaction.select().from(
    workshopSubmissions,
  ).where(eq(workshopSubmissions.workItemId, workflow.workItemId)));
  if (existingSubmission) {
    if (workflow.status !== 'awaiting_review' || !draft.frozen) return failure('SUBMISSION_CONFLICT');
    const replay = yield* projectSubmittedVersion(transaction, existingSubmission, false);
    return replay.ok ? success({ kind: 'replay' as const, submission: replay.value }) : replay;
  }
  // A card owns its core and built-in DLC identities, including published
  // injection history. Every release passes here, so none can claim one.
  if (isCardOwner(packageRow.packageId) || workflow.status !== 'draft' || draft.frozen) {
    return failure('DRAFT_NOT_EDITABLE');
  }

  const target: LockedSubmissionTarget = Object.freeze({
    actor: record.actor,
    packageRecordId: packageRow.packageRecordId,
    packageId: packageRow.packageId,
    packageType: packageRow.packageType,
    ownerProfileId: packageRow.ownerProfileId,
    workItemId: workflow.workItemId,
    baseReleaseId: workflow.baseReleaseId,
    draftId: record.draftId,
    revision: draft.revision,
    sourceDraftHash: draft.contentHash,
    sourceDraftPayloadBytes: draft.payloadBytes,
    lockedUsageLedgers: usageLedgers,
  });
  const value: BeginValidationSubmissionResult = {
    kind: 'locked',
    target,
  };
  return success(value);
});

export const loadSubmissionCandidate = Effect.fn('validation.load-submission-candidate')(function* (
  transaction: WorkshopDatabaseTransaction,
  record: LoadValidationSubmissionCandidateRecord,
): Effect.fn.Return<ValidationPersistenceResult<ValidationSubmissionCandidate>, unknown> {
  // Scan identity scalars; only the chosen run's report and envelopes are read.
  const scanned = yield* awaitPort(transaction.select({
    envelopeIdentity: validationSnapshotEnvelopeIdentity,
    validationRunId: workshopValidationRuns.validationRunId,
    status: workshopValidationRuns.status,
    ...validationSnapshotLineageSelection,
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
  )).orderBy(desc(workshopValidationRuns.createdAt)));

  let chosen: (typeof scanned)[number] | undefined;
  for (const row of scanned) {
    let identity: ValidationSnapshotIdentity;
    try {
      identity = decodeValidationSnapshotIdentity(row.envelopeIdentity, row);
    } catch (cause) {
      return failure('VALIDATION_INFRASTRUCTURE_FAILED', cause);
    }
    if (identity.catalogHash !== record.catalogHash) continue;
    chosen = row;
    break;
  }
  if (chosen === undefined || chosen.status !== 'completed') {
    return failure('VALIDATION_RUN_STALE');
  }

  const [candidateRow] = yield* awaitPort(transaction.select({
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
  ).where(eq(workshopValidationRuns.validationRunId, chosen.validationRunId)));
  // The chosen run was removed between the scan and this read.
  if (!candidateRow) return failure('VALIDATION_RUN_STALE');
  return settleCandidate(record, candidateRow);
});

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
    return failure('VALIDATION_INFRASTRUCTURE_FAILED', cause);
  }
  if (
    snapshot.sourceDraftHash !== record.target.sourceDraftHash
    || snapshot.catalogHash !== record.catalogHash
  ) {
    return failure('VALIDATION_RUN_STALE');
  }
  if (
    snapshot.packageRecordId !== record.target.packageRecordId
    || snapshot.packageId !== record.target.packageId
    || snapshot.workItemId !== record.target.workItemId
  ) {
    return failure('SUBMISSION_CONFLICT');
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
    return failure('VALIDATION_INFRASTRUCTURE_FAILED', cause);
  }
  if (
    report.status !== 'completed'
    || !validationExecutionReportMatchesLineage(
      report, validationReportLineage(run, candidateRow.snapshotHash, snapshot),
    )
    || !validationReportMatchesRunCounts(report, run)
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
  const projection = encodeSubmissionCandidate(snapshot);
  if (projection === null) return failure('VALIDATION_INFRASTRUCTURE_FAILED');
  const verified = verifySubmissionCandidateProjection({
    envelope: run.submissionCandidateEnvelope,
    contentHash: run.submissionContentHash,
    payloadBytes: run.submissionPayloadBytes,
  }, projection);
  if (!verified.ok) return verified;
  const content = verified.value;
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

export const promoteSubmission = Effect.fn('validation.promote-submission')(function* (
  options: DrizzleWorkshopValidationPersistenceOptions,
  transaction: WorkshopDatabaseTransaction,
  record: PromoteValidationSubmissionRecord,
): Effect.fn.Return<ValidationPersistenceResult<PromotedValidationSubmission>, unknown> {
  // loadSubmissionCandidate verified this content in this transaction, for
  // the target and actor beginSubmission admitted.
  const { target, content: verifiedContent } = record.candidate;

  // The package, usage ledger, workflow and Draft rows stay locked from
  // beginSubmission. Private image owners are not locked, so the ledger set
  // must still cover every owner.
  const usageProfileIds = yield* readPackageUsageProfileIds(
    transaction,
    target.packageRecordId,
    requiredUsageProfileIds(target.packageType, target.ownerProfileId),
  );
  if (
    usageProfileIds.length !== target.lockedUsageLedgers.length
    || usageProfileIds.some(
      (profileId, index) => profileId !== target.lockedUsageLedgers[index]?.profileId,
    )
  ) {
    return failure('SUBMISSION_CONFLICT');
  }

  const [allocation] = yield* awaitPort(transaction.select({
    workItemId: workshopUnpublishedQuotaAllocations.workItemId,
    contentOwnerProfileId: workshopUnpublishedQuotaAllocations.contentOwnerProfileId,
    contentBytes: workshopUnpublishedQuotaAllocations.contentBytes,
  }).from(workshopUnpublishedQuotaAllocations).where(eq(
    workshopUnpublishedQuotaAllocations.packageRecordId,
    target.packageRecordId,
  )).for('update'));
  if (!allocation) return failure('DRAFT_NOT_FOUND');

  // beginSubmission found no Submission under the workflow lock, which still
  // holds the workflow in draft, so any Submission found now is a conflict.
  const [existingSubmission] = yield* awaitPort(transaction.select({
    submissionId: workshopSubmissions.submissionId,
  }).from(workshopSubmissions).where(eq(workshopSubmissions.workItemId, target.workItemId)));
  if (existingSubmission) return failure('SUBMISSION_CONFLICT');
  const draftCharge = unpublishedContentCharge(target, target.sourceDraftPayloadBytes);
  if (
    allocation.workItemId !== target.workItemId
    || allocation.contentBytes !== draftCharge.contentBytes
    || allocation.contentOwnerProfileId !== draftCharge.contentOwnerProfileId
    || target.baseReleaseId
      !== (record.candidate.snapshot.baseRelease?.releaseId ?? null)
  ) {
    return failure('DRAFT_REVISION_CONFLICT');
  }

  const submissionContentBytes = unpublishedContentCharge(target, verifiedContent.payloadBytes).contentBytes;
  if (target.packageType === 'mod') {
    const contentUsage = target.lockedUsageLedgers.find(
      ({ profileId }) => profileId === target.ownerProfileId,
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

  const assetIds = verifiedContent.assetIds;
  const privateAssetIds: string[] = [];
  const inheritedAssetSources: Record<string, ValidationAssetSourceV1> = {};
  for (const assetId of assetIds) {
    const frozenSource = record.candidate.snapshot.assetSources[assetId];
    const contentAsset = verifiedContent.data.assets[assetId];
    if (
      !frozenSource
      || !contentAsset
      || !safeCanonicalJsonEquals(contentAsset.source, frozenSource)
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
    const inherited = yield* loadInheritedReleaseValidationProjection(
      transaction,
      {
        baseReleaseId: record.candidate.snapshot.baseRelease.releaseId,
        packageRecordId: target.packageRecordId,
        packageId: target.packageId,
        packageType: target.packageType,
        blobEnvironment: options.blobEnvironment,
        draft: record.candidate.snapshot.draft.data,
      },
    );
    if (
      !inherited
      || !safeCanonicalJsonEquals(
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
    if (!safeCanonicalJsonEquals(usedInheritedSources, inheritedAssetSources)) {
      return failure('SOURCE_BINDING_INVALID');
    }
  }

  const sourceRows = privateAssetIds.length === 0 ? [] : (yield* awaitPort(transaction.select({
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
      privateAssetIds.map((assetId) => workshopAssetUuid(assetId)),
    ),
  )).orderBy(asc(workshopValidationSnapshotPrivateImageSources.assetId))
    .for('update', { of: workshopPrivateImageObjects })));
  if (sourceRows.length !== privateAssetIds.length) {
    return failure('SOURCE_BINDING_INVALID');
  }
  const privateAssetIdSet = new Set(privateAssetIds);
  for (const sourceRow of sourceRows) {
    const assetId = workshopAssetId(sourceRow.assetId);
    const asset = verifiedContent.data.assets[assetId];
    const frozenSource = record.candidate.snapshot.assetSources[assetId];
    if (
      !asset
      || asset.source.kind !== 'draft_private'
      || frozenSource?.kind !== 'draft_private'
      || !privateAssetIdSet.has(assetId)
      || asset.source.environment !== options.blobEnvironment
      || asset.source.privateObjectId !== sourceRow.privateObjectId
      || asset.blobId !== sourceRow.blobId
      || !safeCanonicalJsonEquals(asset.source, frozenSource)
      || sourceRow.environment !== options.blobEnvironment
      || sourceRow.state !== 'active'
      || sourceRow.sha256 !== frozenSource.sha256
      || sourceRow.mimeType !== frozenSource.mimeType
      || sourceRow.normalizerVersion !== frozenSource.normalizerVersion
      || sourceRow.width !== frozenSource.width
      || sourceRow.height !== frozenSource.height
      || sourceRow.byteLength !== frozenSource.byteLength
      || sourceRow.quotaReleasedAt !== null
      || sourceRow.packageRecordId !== target.packageRecordId
      || (
        target.packageType === 'mod'
        && sourceRow.ownerProfileId !== target.ownerProfileId
      )
    ) {
      return failure('SOURCE_BINDING_INVALID');
    }
  }

  const [inserted] = yield* awaitPort(transaction.insert(workshopSubmissions).values({
    submissionId: record.submissionId,
    packageRecordId: target.packageRecordId,
    packageId: target.packageId,
    workItemId: target.workItemId,
    validationRunId: record.candidate.validationRunId,
    contentHash: verifiedContent.contentHash,
    reviewQueueSummaryEnvelope: encodeSubmissionReviewQueueSummary(
      verifiedContent.data,
    ).envelope,
    version: verifiedContent.data.package.version,
    submittedByProfileId: target.actor.profileId,
  }).returning());
  if (!inserted) return failure('SUBMISSION_CONFLICT');
  // The submission retains its Regex/script resources under its own lifetime.
  yield* insertFrozenEntryContentReferences(
    transaction,
    { kind: 'submission', submissionId: inserted.submissionId },
    target.packageRecordId,
    collectDraftEntryContentSources(verifiedContent.data),
  );

  const [updatedAllocation] = yield* awaitPort(transaction.update(
    workshopUnpublishedQuotaAllocations,
  ).set({
    contentBytes: submissionContentBytes,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(
      workshopUnpublishedQuotaAllocations.packageRecordId,
      target.packageRecordId,
    ),
    eq(workshopUnpublishedQuotaAllocations.workItemId, target.workItemId),
  )).returning({
    packageRecordId: workshopUnpublishedQuotaAllocations.packageRecordId,
  }));
  if (!updatedAllocation) return failure('SUBMISSION_CONFLICT');

  if (sourceRows.length > 0) {
    yield* awaitPort(transaction.insert(workshopSubmissionPrivateImageReferences).values(
      sourceRows.map((sourceRow) => ({
        submissionId: inserted.submissionId,
        assetId: sourceRow.assetId,
        privateObjectId: sourceRow.privateObjectId,
        blobId: sourceRow.blobId,
      })),
    ));
  }
  const { drafts } = options;
  const draftObjectIds = [...new Set((yield* awaitPort(drafts.readPrivateImageReferences(
    transaction,
    target.draftId,
  ))).map(({ privateObjectId }) => privateObjectId))];
  const draftPrivateObjectIds = draftObjectIds.length === 0
    ? []
    : (yield* awaitPort(transaction.select({
        privateObjectId: workshopPrivateImageObjects.privateObjectId,
      }).from(workshopPrivateImageObjects).where(inArray(
        workshopPrivateImageObjects.privateObjectId,
        draftObjectIds,
      )).orderBy(asc(workshopPrivateImageObjects.privateObjectId))
        .for('update'))).map(({ privateObjectId }) => privateObjectId);
  yield* awaitPort(drafts.deletePrivateImageReferences(transaction, target.draftId));
  const finalPrivateObjects = draftPrivateObjectIds.length === 0
    ? []
    : (yield* awaitPort(transaction.select({
        privateObjectId: workshopPrivateImageObjects.privateObjectId,
        state: workshopPrivateImageObjects.state,
        referenceCount: workshopPrivateImageObjects.referenceCount,
        unreferencedAt: workshopPrivateImageObjects.unreferencedAt,
      }).from(workshopPrivateImageObjects).where(inArray(
        workshopPrivateImageObjects.privateObjectId,
        draftPrivateObjectIds,
      )).orderBy(asc(workshopPrivateImageObjects.privateObjectId))
        .for('update')));
  const cleanupOutboxIds: string[] = [];
  for (const object of finalPrivateObjects) {
    if (
      object.state !== 'active'
      || object.referenceCount !== 0
      || object.unreferencedAt === null
    ) continue;
    const scheduled = yield* enqueueDisposablePrivateObjectGc(transaction, {
      privateObjectId: object.privateObjectId,
      transitionedAt: object.unreferencedAt,
      outboxId: uuidV7(),
    });
    if (!scheduled) {
      throw new Error('Submitted Draft private image could not enter GC');
    }
    if (scheduled.created) cleanupOutboxIds.push(scheduled.outboxId);
  }

  const frozen = yield* awaitPort(drafts.freezeDraft(transaction, {
    draftId: target.draftId,
    revision: target.revision,
    contentHash: target.sourceDraftHash,
  }));
  if (!frozen) return failure('DRAFT_REVISION_CONFLICT');

  const [awaitingReview] = yield* awaitPort(transaction.update(
    workshopPackageVersionWorkflows,
  ).set({
    status: 'awaiting_review',
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(
      workshopPackageVersionWorkflows.workItemId,
      target.workItemId,
    ),
    eq(workshopPackageVersionWorkflows.status, 'draft'),
  )).returning({ workItemId: workshopPackageVersionWorkflows.workItemId }));
  if (!awaitingReview) return failure('SUBMISSION_CONFLICT');

  const projected = yield* projectSubmittedVersion(transaction, inserted, true);
  return projected.ok
    ? success(Object.freeze({
        submission: projected.value,
        cleanupOutboxIds: Object.freeze(cleanupOutboxIds),
      }))
    : projected;
});
