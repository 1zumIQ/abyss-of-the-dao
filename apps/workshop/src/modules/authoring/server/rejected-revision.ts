import 'server-only';

import { createHash } from 'node:crypto';

import { WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES } from '@/modules/assets/domain';
import {
  WORKSHOP_MUTABLE_DRAFT_QUOTA_BYTES,
  projectSubmissionContentDataToAuthoringDraft,
  requireWorkshopAuthoringDraftSectionSizes,
} from '@/modules/authoring/domain';
import { encodeAuthoringDraftForStorage } from '@/modules/content/server';
import {
  hasWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import {
  submissionContentCodec,
  type SubmissionContentDataV1,
} from '@/modules/validation/domain';
import {
  workshopAuthoringDrafts,
  workshopDraftPrivateImageReferences,
  workshopPackageAssetIdentities,
  workshopPackageEntryIdentities,
  workshopPackages,
  workshopPackageVersionWorkflows,
  workshopPrivateImageObjects,
  workshopReviewDecisions,
  workshopSubmissionPrivateImageReferences,
  workshopSubmissions,
  workshopProfileUsage,
} from '@/platform/database/schema';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import {
  and,
  asc,
  eq,
  inArray,
  isNull,
  sql,
} from 'drizzle-orm';

import {
  lockWorkshopPackageUsage,
  type LockedWorkshopPackageUsage,
} from './drizzle-package-usage-lock';

export type RejectedRevisionFailureCode =
  | 'SUBMISSION_NOT_FOUND'
  | 'SUBMISSION_NOT_REJECTED'
  | 'SUBMISSION_SNAPSHOT_CONFLICT'
  | 'REJECTED_REVISION_FORBIDDEN'
  | 'REJECTED_REVISION_CONFLICT'
  | 'SUBMISSION_DATA_INVALID'
  | 'PROFILE_USAGE_NOT_FOUND'
  | 'MUTABLE_DRAFT_QUOTA_EXCEEDED'
  | 'PRIVATE_BLOB_QUOTA_EXCEEDED'
  | 'REJECTED_REVISION_INFRASTRUCTURE_FAILED';

export type CreateDraftFromRejectedSubmissionRecord = Readonly<{
  actor: WorkshopActor;
  submissionId: string;
  expectedSnapshotHash: string;
  workItemId: string;
  draftId: string;
}>;

export type CreatedRejectedRevisionDraft = Readonly<{
  revisedFromSubmissionId: string;
  packageRecordId: string;
  workItemId: string;
  draftId: string;
  revision: 0;
  createdAt: string;
}>;

export type CreateDraftFromRejectedSubmissionResult =
  | Readonly<{
      ok: true;
      value: CreatedRejectedRevisionDraft;
      changed: boolean;
    }>
  | Readonly<{ ok: false; code: RejectedRevisionFailureCode }>;

export type CreateDraftFromRejectedSubmission = (
  transaction: WorkshopDatabaseTransaction,
  record: CreateDraftFromRejectedSubmissionRecord,
) => Promise<CreateDraftFromRejectedSubmissionResult>;

type LockedPackage = Readonly<{
  packageRecordId: string;
  packageId: string | null;
  packageType: 'dlc' | 'mod';
  ownerProfileId: string | null;
  publisherId: string | null;
}>;

type PrivateSubmissionSource = Readonly<{
  assetId: string;
  privateObjectId: string;
  blobId: string;
  ownerProfileId: string;
  objectPackageRecordId: string | null;
  environment: 'preview' | 'production';
  state: string;
  objectBlobId: string;
  sha256: string;
  mimeType: string;
  normalizerVersion: string;
  width: number;
  height: number;
  byteLength: number;
  referenceCount: number;
  mutableReferenceCount: number;
  quotaReleasedAt: Date | null;
}>;

const success = (
  value: CreatedRejectedRevisionDraft,
  changed: boolean,
): CreateDraftFromRejectedSubmissionResult => ({
  ok: true,
  value: Object.freeze(value),
  changed,
});

const failure = (
  code: RejectedRevisionFailureCode,
): CreateDraftFromRejectedSubmissionResult => ({ ok: false, code });

function canCreateRevision(actor: WorkshopActor, lockedPackage: LockedPackage): boolean {
  if (lockedPackage.packageType === 'dlc') {
    return hasWorkshopCapability(actor, 'manage_dlc');
  }
  return lockedPackage.ownerProfileId === actor.profileId
    && hasWorkshopCapability(actor, 'edit_owned_mod');
}

function hashEnvelope(envelope: unknown): Readonly<{
  contentHash: string;
  payloadBytes: number;
}> {
  const canonicalJson = requireCanonicalJson(envelope);
  const bytes = Buffer.from(canonicalJson, 'utf8');
  return Object.freeze({
    contentHash: createHash('sha256').update(bytes).digest('hex'),
    payloadBytes: bytes.byteLength,
  });
}

function exactIdentityRows(
  expectedIds: readonly string[],
  rows: readonly Readonly<{ id: string }>[],
): boolean {
  if (rows.length !== expectedIds.length) return false;
  const expected = new Set(expectedIds);
  return expected.size === expectedIds.length && rows.every(({ id }) => expected.has(id));
}

function exactPrivateSource(
  source: PrivateSubmissionSource,
  expected: Extract<
    SubmissionContentDataV1['assets'][string]['source'],
    { kind: 'draft_private' }
  >,
  packageRecordId: string,
): boolean {
  return source.privateObjectId === expected.privateObjectId
    && source.blobId === expected.blobId
    && source.objectBlobId === expected.blobId
    && source.objectPackageRecordId === packageRecordId
    && source.environment === expected.environment
    && source.state === 'active'
    && source.sha256 === expected.sha256
    && source.mimeType === expected.mimeType
    && source.normalizerVersion === expected.normalizerVersion
    && source.width === expected.width
    && source.height === expected.height
    && source.byteLength === expected.byteLength
    && source.referenceCount > source.mutableReferenceCount
    && source.mutableReferenceCount === 0
    && source.quotaReleasedAt !== null;
}

function privateQuotaAvailable(
  usageByProfileId: ReadonlyMap<string, LockedWorkshopPackageUsage>,
  sources: readonly PrivateSubmissionSource[],
): boolean {
  const restoredBytes = new Map<string, number>();
  for (const source of sources) {
    restoredBytes.set(
      source.ownerProfileId,
      (restoredBytes.get(source.ownerProfileId) ?? 0) + source.byteLength,
    );
  }
  for (const [profileId, byteLength] of restoredBytes) {
    const usage = usageByProfileId.get(profileId);
    if (
      !usage
      || usage.privateBlobBytes + usage.privateBlobReservedBytes + byteLength
        > WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES
    ) {
      return false;
    }
  }
  return true;
}

async function createDraftFromRejectedSubmissionInSavepoint(
  transaction: WorkshopDatabaseTransaction,
  record: CreateDraftFromRejectedSubmissionRecord,
): Promise<CreateDraftFromRejectedSubmissionResult> {
  const [lookup] = await transaction.select({
    packageRecordId: workshopSubmissions.packageRecordId,
    workItemId: workshopSubmissions.workItemId,
  }).from(workshopSubmissions).where(eq(
    workshopSubmissions.submissionId,
    record.submissionId,
  )).limit(1);
  if (!lookup) return failure('SUBMISSION_NOT_FOUND');

  // Shared package mutations serialize here, before any profile usage or child row lock.
  const [lockedPackage] = await transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    packageId: workshopPackages.packageId,
    packageType: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
    publisherId: workshopPackages.publisherId,
  }).from(workshopPackages).where(and(
    eq(workshopPackages.packageRecordId, lookup.packageRecordId),
    isNull(workshopPackages.deletedAt),
  )).for('update');
  if (!lockedPackage) return failure('SUBMISSION_NOT_FOUND');
  if (!canCreateRevision(record.actor, lockedPackage)) {
    return failure('REJECTED_REVISION_FORBIDDEN');
  }

  // Reuse the package-wide owner discovery and lexical usage lock order used by deletion.
  // The database reference trigger remains authoritative for the actual quota transfer.
  const usageByProfileId = await lockWorkshopPackageUsage(
    transaction,
    lockedPackage.packageRecordId,
    [record.actor.profileId],
  );
  if (!usageByProfileId) return failure('PROFILE_USAGE_NOT_FOUND');

  const [sourceWorkflow] = await transaction.select({
    workItemId: workshopPackageVersionWorkflows.workItemId,
    packageRecordId: workshopPackageVersionWorkflows.packageRecordId,
    baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
    status: workshopPackageVersionWorkflows.status,
    completedAt: workshopPackageVersionWorkflows.completedAt,
  }).from(workshopPackageVersionWorkflows).where(and(
    eq(workshopPackageVersionWorkflows.workItemId, lookup.workItemId),
    eq(workshopPackageVersionWorkflows.packageRecordId, lockedPackage.packageRecordId),
  )).for('update');
  if (!sourceWorkflow) return failure('SUBMISSION_NOT_FOUND');

  const [submission] = await transaction.select({
    submissionId: workshopSubmissions.submissionId,
    packageRecordId: workshopSubmissions.packageRecordId,
    packageId: workshopSubmissions.packageId,
    workItemId: workshopSubmissions.workItemId,
    snapshotId: workshopSubmissions.snapshotId,
    snapshotHash: workshopSubmissions.snapshotHash,
    contentEnvelope: workshopSubmissions.contentEnvelope,
    contentHash: workshopSubmissions.contentHash,
    payloadBytes: workshopSubmissions.payloadBytes,
    version: workshopSubmissions.version,
  }).from(workshopSubmissions).where(and(
    eq(workshopSubmissions.submissionId, record.submissionId),
    eq(workshopSubmissions.packageRecordId, lockedPackage.packageRecordId),
    eq(workshopSubmissions.workItemId, sourceWorkflow.workItemId),
  )).for('update');
  if (!submission) return failure('SUBMISSION_NOT_FOUND');

  const [decision] = await transaction.select({
    decisionId: workshopReviewDecisions.decisionId,
    submissionId: workshopReviewDecisions.submissionId,
    packageRecordId: workshopReviewDecisions.packageRecordId,
    workItemId: workshopReviewDecisions.workItemId,
    outcome: workshopReviewDecisions.outcome,
  }).from(workshopReviewDecisions).where(and(
    eq(workshopReviewDecisions.submissionId, submission.submissionId),
    eq(workshopReviewDecisions.packageRecordId, lockedPackage.packageRecordId),
    eq(workshopReviewDecisions.workItemId, sourceWorkflow.workItemId),
  )).for('update');
  if (
    sourceWorkflow.status !== 'rejected'
    || sourceWorkflow.completedAt === null
    || !decision
    || decision.outcome !== 'rejected'
  ) {
    return failure('SUBMISSION_NOT_REJECTED');
  }
  if (submission.snapshotHash !== record.expectedSnapshotHash) {
    return failure('SUBMISSION_SNAPSHOT_CONFLICT');
  }

  const persistedIdentity = hashEnvelope(submission.contentEnvelope);
  if (
    persistedIdentity.contentHash !== submission.contentHash
    || persistedIdentity.payloadBytes !== submission.payloadBytes
  ) {
    return failure('SUBMISSION_DATA_INVALID');
  }
  const decodedContent = submissionContentCodec.safeDecode(submission.contentEnvelope);
  if (!decodedContent.success) return failure('SUBMISSION_DATA_INVALID');
  const content = decodedContent.data.data;
  const submittedPackage = content.package;
  if (
    submittedPackage.id !== submission.packageId
    || submittedPackage.version !== submission.version
    || submittedPackage.type !== lockedPackage.packageType
    || lockedPackage.packageId !== submission.packageId
  ) {
    return failure('SUBMISSION_DATA_INVALID');
  }
  if (
    lockedPackage.packageType === 'mod'
    && (
      submittedPackage.type !== 'mod'
      || submittedPackage.publisherId !== lockedPackage.publisherId
      || lockedPackage.ownerProfileId !== record.actor.profileId
    )
  ) {
    return failure('SUBMISSION_DATA_INVALID');
  }

  const inheritedSources = Object.values(content.assets)
    .map(({ source }) => source)
    .filter((source) => source.kind === 'inherited_release');
  if (
    inheritedSources.some(({ releaseId }) => releaseId !== sourceWorkflow.baseReleaseId)
    || (inheritedSources.length > 0 && sourceWorkflow.baseReleaseId === null)
  ) {
    return failure('SUBMISSION_DATA_INVALID');
  }

  let projectedDraft;
  try {
    projectedDraft = projectSubmissionContentDataToAuthoringDraft(content);
    requireWorkshopAuthoringDraftSectionSizes(projectedDraft);
  } catch {
    return failure('SUBMISSION_DATA_INVALID');
  }
  const encodedDraft = encodeAuthoringDraftForStorage(projectedDraft);

  const entryIds = Object.keys(projectedDraft.entries)
    .map((entryId) => entryId.slice('entry_'.length));
  const assetIds = Object.keys(projectedDraft.assets)
    .map((assetId) => assetId.slice('asset_'.length));
  const entryRows = entryIds.length === 0 ? [] : await transaction.select({
    id: workshopPackageEntryIdentities.entryId,
  }).from(workshopPackageEntryIdentities).where(and(
    eq(workshopPackageEntryIdentities.packageRecordId, lockedPackage.packageRecordId),
    inArray(workshopPackageEntryIdentities.entryId, entryIds),
  ));
  const assetRows = assetIds.length === 0 ? [] : await transaction.select({
    id: workshopPackageAssetIdentities.assetId,
  }).from(workshopPackageAssetIdentities).where(and(
    eq(workshopPackageAssetIdentities.packageRecordId, lockedPackage.packageRecordId),
    inArray(workshopPackageAssetIdentities.assetId, assetIds),
  ));
  if (
    !exactIdentityRows(entryIds, entryRows)
    || !exactIdentityRows(assetIds, assetRows)
  ) {
    return failure('SUBMISSION_DATA_INVALID');
  }

  const [existingRevision] = await transaction.select({
    workItemId: workshopPackageVersionWorkflows.workItemId,
    packageRecordId: workshopPackageVersionWorkflows.packageRecordId,
    baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
    createdAt: workshopPackageVersionWorkflows.createdAt,
  }).from(workshopPackageVersionWorkflows).where(and(
    eq(
      workshopPackageVersionWorkflows.revisedFromSubmissionId,
      submission.submissionId,
    ),
    eq(
      workshopPackageVersionWorkflows.packageRecordId,
      lockedPackage.packageRecordId,
    ),
  )).for('update');
  if (existingRevision) {
    const [existingDraft] = await transaction.select({
      draftId: workshopAuthoringDrafts.draftId,
    }).from(workshopAuthoringDrafts).where(eq(
      workshopAuthoringDrafts.workItemId,
      existingRevision.workItemId,
    ));
    if (
      !existingDraft
      || existingRevision.baseReleaseId !== sourceWorkflow.baseReleaseId
    ) {
      return failure('REJECTED_REVISION_CONFLICT');
    }
    return success({
      revisedFromSubmissionId: submission.submissionId,
      packageRecordId: lockedPackage.packageRecordId,
      workItemId: existingRevision.workItemId,
      draftId: existingDraft.draftId,
      revision: 0,
      createdAt: existingRevision.createdAt.toISOString(),
    }, false);
  }

  const privateAssets = Object.entries(content.assets)
    .filter((entry): entry is [
      string,
      typeof entry[1] & { source: Extract<typeof entry[1]['source'], {
        kind: 'draft_private';
      }> },
    ] => entry[1].source.kind === 'draft_private')
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
  const privateSources = await transaction.select({
    assetId: workshopSubmissionPrivateImageReferences.assetId,
    privateObjectId: workshopSubmissionPrivateImageReferences.privateObjectId,
    blobId: workshopSubmissionPrivateImageReferences.blobId,
    ownerProfileId: workshopPrivateImageObjects.ownerProfileId,
    objectPackageRecordId: workshopPrivateImageObjects.packageRecordId,
    environment: workshopPrivateImageObjects.environment,
    state: workshopPrivateImageObjects.state,
    objectBlobId: workshopPrivateImageObjects.blobId,
    sha256: workshopPrivateImageObjects.sha256,
    mimeType: workshopPrivateImageObjects.mimeType,
    normalizerVersion: workshopPrivateImageObjects.normalizerVersion,
    width: workshopPrivateImageObjects.width,
    height: workshopPrivateImageObjects.height,
    byteLength: workshopPrivateImageObjects.byteLength,
    referenceCount: workshopPrivateImageObjects.referenceCount,
    mutableReferenceCount: workshopPrivateImageObjects.mutableReferenceCount,
    quotaReleasedAt: workshopPrivateImageObjects.quotaReleasedAt,
  }).from(workshopSubmissionPrivateImageReferences).innerJoin(
    workshopPrivateImageObjects,
    eq(
      workshopPrivateImageObjects.privateObjectId,
      workshopSubmissionPrivateImageReferences.privateObjectId,
    ),
  ).where(and(
    eq(
      workshopSubmissionPrivateImageReferences.submissionId,
      submission.submissionId,
    ),
    eq(
      workshopSubmissionPrivateImageReferences.packageRecordId,
      lockedPackage.packageRecordId,
    ),
  )).orderBy(
    asc(workshopPrivateImageObjects.privateObjectId),
    asc(workshopSubmissionPrivateImageReferences.assetId),
  ).for('update', { of: workshopPrivateImageObjects });
  if (privateSources.length !== privateAssets.length) {
    return failure('SUBMISSION_DATA_INVALID');
  }
  const sourceByAssetId = new Map(
    privateSources.map((source) => [`asset_${source.assetId}`, source]),
  );
  for (const [assetId, asset] of privateAssets) {
    const source = sourceByAssetId.get(assetId);
    if (
      !source
      || !exactPrivateSource(
        source,
        asset.source,
        lockedPackage.packageRecordId,
      )
      || (
        lockedPackage.packageType === 'mod'
        && source.ownerProfileId !== record.actor.profileId
      )
    ) {
      return failure('SUBMISSION_DATA_INVALID');
    }
  }
  if (!privateQuotaAvailable(usageByProfileId, privateSources)) {
    return failure('PRIVATE_BLOB_QUOTA_EXCEEDED');
  }

  const actorUsage = usageByProfileId.get(record.actor.profileId);
  if (!actorUsage) return failure('PROFILE_USAGE_NOT_FOUND');
  if (
    lockedPackage.packageType === 'mod'
    && actorUsage.mutableDraftBytes + encodedDraft.payloadBytes
      > WORKSHOP_MUTABLE_DRAFT_QUOTA_BYTES
  ) {
    return failure('MUTABLE_DRAFT_QUOTA_EXCEEDED');
  }

  const [createdWorkflow] = await transaction.insert(
    workshopPackageVersionWorkflows,
  ).values({
    workItemId: record.workItemId,
    packageRecordId: lockedPackage.packageRecordId,
    baseReleaseId: sourceWorkflow.baseReleaseId,
    revisedFromSubmissionId: submission.submissionId,
    status: 'draft',
    createdByProfileId: record.actor.profileId,
  }).returning({
    workItemId: workshopPackageVersionWorkflows.workItemId,
    createdAt: workshopPackageVersionWorkflows.createdAt,
  });
  if (!createdWorkflow) {
    throw new Error('Rejected revision workflow insert returned no row');
  }

  const [createdDraft] = await transaction.insert(workshopAuthoringDrafts).values({
    draftId: record.draftId,
    workItemId: createdWorkflow.workItemId,
    revision: 0,
    contentEnvelope: encodedDraft.envelope,
    contentHash: encodedDraft.contentHash,
    payloadBytes: encodedDraft.payloadBytes,
    createdByProfileId: record.actor.profileId,
    updatedByProfileId: record.actor.profileId,
  }).returning({ draftId: workshopAuthoringDrafts.draftId });
  if (!createdDraft) {
    throw new Error('Rejected revision Draft insert returned no row');
  }

  if (lockedPackage.packageType === 'mod') {
    const updatedUsage = await transaction.update(workshopProfileUsage).set({
      mutableDraftBytes: actorUsage.mutableDraftBytes + encodedDraft.payloadBytes,
      updatedAt: sql`statement_timestamp()`,
    }).where(eq(
      workshopProfileUsage.profileId,
      record.actor.profileId,
    )).returning({ profileId: workshopProfileUsage.profileId });
    if (updatedUsage.length !== 1) {
      throw new Error('Rejected revision mutable Draft usage update returned no row');
    }
  }

  if (privateSources.length > 0) {
    await transaction.insert(workshopDraftPrivateImageReferences).values(
      privateSources.map((source) => ({
        draftId: createdDraft.draftId,
        assetId: source.assetId,
        privateObjectId: source.privateObjectId,
        packageRecordId: lockedPackage.packageRecordId,
      })),
    );
  }

  return success({
    revisedFromSubmissionId: submission.submissionId,
    packageRecordId: lockedPackage.packageRecordId,
    workItemId: createdWorkflow.workItemId,
    draftId: createdDraft.draftId,
    revision: 0,
    createdAt: createdWorkflow.createdAt.toISOString(),
  }, true);
}

/**
 * Atomically restores one editable Draft from an immutable rejected submission.
 * A nested transaction contains database-trigger failures so callers receive a
 * safe infrastructure outcome without leaving their request transaction aborted.
 */
export const createDraftFromRejectedSubmission: CreateDraftFromRejectedSubmission = async (
  transaction,
  record,
) => {
  try {
    return await transaction.transaction((savepoint) => (
      createDraftFromRejectedSubmissionInSavepoint(savepoint, record)
    ));
  } catch {
    return failure('REJECTED_REVISION_INFRASTRUCTURE_FAILED');
  }
};
