import 'server-only';

import { syncDraftEntryContentReferences } from '@daoyuan/assets/server/drizzle-entry-content-references';
import { collectDraftEntryContentSources } from '@daoyuan/domain/mod-content/draft';

import { createHash } from 'node:crypto';

import {
  projectSubmissionContentDataToAuthoringDraft,
} from '@daoyuan/editor/authoring/domain';
import {
  requireWorkshopAuthoringDraftSectionSizes,
} from '@daoyuan/editor/domain/section-size';
import { encodeAuthoringDraftForStorage } from '@daoyuan/editor/drafts/draft-storage';
import {
  WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES,
  hasWorkshopPackageMutationCapability,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  rejectedRevisionReadModelSchemaV1,
  type CreateAuthorRejectedRevisionRequestCommandV1,
} from '@daoyuan/review/domain';
import {
  createDrizzleWorkshopReviewReadPersistence,
} from '@daoyuan/review/server/drizzle-read-persistence';
import {
  readReviewSubmissionRejection,
  reviewFailure,
} from '@daoyuan/review/server/review-access';
import {
  authorRejectionCasTokenMatches,
  projectAuthorRejectedRevisionTransport,
} from '@daoyuan/review/server/transport';
import { lockSubmissionReviewDecision } from '@daoyuan/review/server/drizzle-decision-lock';
import {
  submissionContentCodec,
  type StoredSubmissionContentData,
} from '@daoyuan/domain/submission/content';
import { frozenRecordIdentityMatches } from '@daoyuan/domain/submission/legacy-entry-content-storage';
import {
  workshopAuthoringDrafts,
  workshopDraftPrivateImageReferences,
  workshopPackageAssetIdentities,
  workshopPackageEntryIdentities,
  workshopPackages,
  workshopPackageVersionWorkflows,
  workshopPrivateImageObjects,
  workshopSubmissionPrivateImageReferences,
  workshopSubmissionLineage,
  workshopSubmissions,
  workshopUnpublishedQuotaAllocations,
} from '@daoyuan/database/workshop/schema';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import {
  and,
  asc,
  eq,
  inArray,
  isNull,
} from 'drizzle-orm';
import { v7 as uuidV7 } from 'uuid';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, inTransaction } from '@daoyuan/effect-kit/ports';

import { lockWorkshopProfileUsage } from './drizzle-package-usage-lock';

type RejectedRevisionFailureCode =
  | 'SUBMISSION_NOT_FOUND'
  | 'SUBMISSION_NOT_REJECTED'
  | 'SUBMISSION_SNAPSHOT_CONFLICT'
  | 'REJECTED_REVISION_FORBIDDEN'
  | 'REJECTED_REVISION_CONFLICT'
  | 'SUBMISSION_DATA_INVALID'
  | 'PROFILE_USAGE_NOT_FOUND'
  | 'MUTABLE_DRAFT_QUOTA_EXCEEDED'
  | 'REJECTED_REVISION_INFRASTRUCTURE_FAILED';

type CreateDraftFromRejectedSubmissionRecord = Readonly<{
  actor: WorkshopActor;
  submissionId: string;
  expectedSnapshotHash: string;
  workItemId: string;
  draftId: string;
}>;

type CreatedRejectedRevisionDraft = Readonly<{
  revisedFromSubmissionId: string;
  packageRecordId: string;
  workItemId: string;
  draftId: string;
  revision: 0;
  createdAt: string;
}>;

type CreateDraftFromRejectedSubmissionResult =
  | Readonly<{
      ok: true;
      value: CreatedRejectedRevisionDraft;
      changed: boolean;
    }>
  | Readonly<{ ok: false; code: RejectedRevisionFailureCode; cause?: unknown }>;

type CreateDraftFromRejectedSubmission = (
  transaction: WorkshopDatabaseTransaction,
  record: CreateDraftFromRejectedSubmissionRecord,
) => Promise<CreateDraftFromRejectedSubmissionResult>;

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
  width: number | null;
  height: number | null;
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
  cause?: unknown,
): CreateDraftFromRejectedSubmissionResult => ({ ok: false, code, ...(cause === undefined ? {} : { cause }) });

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
    StoredSubmissionContentData['assets'][string]['source'],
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
    && source.quotaReleasedAt === null;
}

const createDraftFromRejectedSubmissionInSavepoint = Effect.fn('editor.create-draft-from-rejected-submission-in-savepoint')(function* (
  transaction: WorkshopDatabaseTransaction,
  record: CreateDraftFromRejectedSubmissionRecord,
): Effect.fn.Return<CreateDraftFromRejectedSubmissionResult, unknown> {
  const [lookup] = yield* awaitPort(transaction.select({
    packageRecordId: workshopSubmissions.packageRecordId,
    workItemId: workshopSubmissions.workItemId,
  }).from(workshopSubmissions).where(eq(
    workshopSubmissions.submissionId,
    record.submissionId,
  )).limit(1));
  if (!lookup) return failure('SUBMISSION_NOT_FOUND');

  // Shared package mutations serialize here, before any profile usage or child row lock.
  const [lockedPackage] = yield* awaitPort(transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    packageId: workshopPackages.packageId,
    packageType: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
    publisherId: workshopPackages.publisherId,
  }).from(workshopPackages).where(and(
    eq(workshopPackages.packageRecordId, lookup.packageRecordId),
    isNull(workshopPackages.deletedAt),
  )).for('update'));
  if (!lockedPackage) return failure('SUBMISSION_NOT_FOUND');
  if (!hasWorkshopPackageMutationCapability(
    record.actor,
    lockedPackage.packageType,
    lockedPackage.ownerProfileId,
    'edit_owned_mod',
  )) {
    return failure('REJECTED_REVISION_FORBIDDEN');
  }

  // Only a MOD owner's content allocation changes; private references move
  // reference counts, not billed bytes.
  const usage = lockedPackage.ownerProfileId === null
    ? null
    : yield* lockWorkshopProfileUsage(transaction, lockedPackage.ownerProfileId);
  if (lockedPackage.packageType === 'mod' && !usage) {
    return failure('PROFILE_USAGE_NOT_FOUND');
  }

  const [sourceWorkflow] = yield* awaitPort(transaction.select({
    workItemId: workshopPackageVersionWorkflows.workItemId,
    packageRecordId: workshopPackageVersionWorkflows.packageRecordId,
    baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
    status: workshopPackageVersionWorkflows.status,
    completedAt: workshopPackageVersionWorkflows.completedAt,
  }).from(workshopPackageVersionWorkflows).where(and(
    eq(workshopPackageVersionWorkflows.workItemId, lookup.workItemId),
    eq(workshopPackageVersionWorkflows.packageRecordId, lockedPackage.packageRecordId),
  )).for('update'));
  if (!sourceWorkflow) return failure('SUBMISSION_NOT_FOUND');

  const [allocation] = yield* awaitPort(transaction.select({
    workItemId: workshopUnpublishedQuotaAllocations.workItemId,
    contentOwnerProfileId: workshopUnpublishedQuotaAllocations.contentOwnerProfileId,
    contentBytes: workshopUnpublishedQuotaAllocations.contentBytes,
  }).from(workshopUnpublishedQuotaAllocations).where(eq(
    workshopUnpublishedQuotaAllocations.packageRecordId,
    lockedPackage.packageRecordId,
  )).for('update'));
  if (
    !allocation
    || allocation.contentOwnerProfileId !== (lockedPackage.packageType === 'mod'
      ? lockedPackage.ownerProfileId
      : null)
  ) {
    return failure('SUBMISSION_DATA_INVALID');
  }

  const [lockedSubmission] = yield* awaitPort(transaction.select({
    submissionId: workshopSubmissions.submissionId,
  }).from(workshopSubmissions).where(and(
    eq(workshopSubmissions.submissionId, record.submissionId),
    eq(workshopSubmissions.packageRecordId, lockedPackage.packageRecordId),
    eq(workshopSubmissions.workItemId, sourceWorkflow.workItemId),
  )).for('update'));
  if (!lockedSubmission) return failure('SUBMISSION_NOT_FOUND');
  const [submission] = yield* awaitPort(transaction.select().from(
    workshopSubmissionLineage,
  ).where(eq(
    workshopSubmissionLineage.submissionId,
    lockedSubmission.submissionId,
  )));
  if (
    !submission
    || submission.contentEnvelope === null
    || submission.payloadBytes === null
  ) return failure('SUBMISSION_NOT_FOUND');

  const decision = yield* lockSubmissionReviewDecision(transaction, {
    submissionId: submission.submissionId,
    packageRecordId: lockedPackage.packageRecordId,
  });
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
  if (!frozenRecordIdentityMatches(
    submission.contentEnvelope,
    { sha256: persistedIdentity.contentHash, payloadBytes: persistedIdentity.payloadBytes },
    { sha256: submission.contentHash, payloadBytes: submission.payloadBytes },
  )) {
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
  } catch (cause) {
    return failure('SUBMISSION_DATA_INVALID', cause);
  }
  const encodedDraft = encodeAuthoringDraftForStorage(projectedDraft);

  const entryIds = Object.keys(projectedDraft.entries)
    .map((entryId) => entryId.slice('entry_'.length));
  const assetIds = Object.keys(projectedDraft.assets)
    .map((assetId) => assetId.slice('asset_'.length));
  const entryRows = entryIds.length === 0 ? [] : (yield* awaitPort(transaction.select({
    id: workshopPackageEntryIdentities.entryId,
  }).from(workshopPackageEntryIdentities).where(and(
    eq(workshopPackageEntryIdentities.packageRecordId, lockedPackage.packageRecordId),
    inArray(workshopPackageEntryIdentities.entryId, entryIds),
  ))));
  const assetRows = assetIds.length === 0 ? [] : (yield* awaitPort(transaction.select({
    id: workshopPackageAssetIdentities.assetId,
  }).from(workshopPackageAssetIdentities).where(and(
    eq(workshopPackageAssetIdentities.packageRecordId, lockedPackage.packageRecordId),
    inArray(workshopPackageAssetIdentities.assetId, assetIds),
  ))));
  if (
    !exactIdentityRows(entryIds, entryRows)
    || !exactIdentityRows(assetIds, assetRows)
  ) {
    return failure('SUBMISSION_DATA_INVALID');
  }

  const [existingRevision] = yield* awaitPort(transaction.select({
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
  )).for('update'));
  if (existingRevision) {
    const [existingDraft] = yield* awaitPort(transaction.select({
      draftId: workshopAuthoringDrafts.draftId,
      payloadBytes: workshopAuthoringDrafts.payloadBytes,
    }).from(workshopAuthoringDrafts).where(eq(
      workshopAuthoringDrafts.workItemId,
      existingRevision.workItemId,
    )));
    if (
      !existingDraft
      || existingRevision.baseReleaseId !== sourceWorkflow.baseReleaseId
      || allocation.workItemId !== existingRevision.workItemId
      || allocation.contentBytes !== (lockedPackage.packageType === 'mod'
        ? existingDraft.payloadBytes
        : 0)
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

  if (
    allocation.workItemId !== sourceWorkflow.workItemId
    || allocation.contentBytes !== (lockedPackage.packageType === 'mod'
      ? submission.payloadBytes
      : 0)
  ) {
    return failure('REJECTED_REVISION_CONFLICT');
  }

  // Projection can change the canonical byte count of a frozen submission.
  // Only the replacement allocation is charged, and replays above cost nothing.
  if (lockedPackage.packageType === 'mod' && usage) {
    const remaining = usage.unpublishedContentBytes - allocation.contentBytes;
    if (remaining < 0) return failure('SUBMISSION_DATA_INVALID');
    if (remaining + encodedDraft.payloadBytes > WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES) {
      return failure('MUTABLE_DRAFT_QUOTA_EXCEEDED');
    }
  }

  const privateAssets = Object.entries(content.assets)
    .filter((entry): entry is [
      string,
      typeof entry[1] & { source: Extract<typeof entry[1]['source'], {
        kind: 'draft_private';
      }> },
    ] => entry[1].source.kind === 'draft_private')
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
  const privateSources = yield* awaitPort(transaction.select({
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
  ).where(eq(
    workshopSubmissionPrivateImageReferences.submissionId,
    submission.submissionId,
  )).orderBy(
    asc(workshopPrivateImageObjects.privateObjectId),
    asc(workshopSubmissionPrivateImageReferences.assetId),
  ).for('update', { of: workshopPrivateImageObjects }));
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
        && source.ownerProfileId !== lockedPackage.ownerProfileId
      )
    ) {
      return failure('SUBMISSION_DATA_INVALID');
    }
  }
  const [createdWorkflow] = yield* awaitPort(transaction.insert(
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
  }));
  if (!createdWorkflow) {
    throw new Error('Rejected revision workflow insert returned no row');
  }

  const [createdDraft] = yield* awaitPort(transaction.insert(workshopAuthoringDrafts).values({
    draftId: record.draftId,
    workItemId: createdWorkflow.workItemId,
    revision: 0,
    contentEnvelope: encodedDraft.envelope,
    contentHash: encodedDraft.contentHash,
    payloadBytes: encodedDraft.payloadBytes,
    baseContentHash: encodedDraft.contentHash,
    basePayloadBytes: encodedDraft.payloadBytes,
    createdByProfileId: record.actor.profileId,
    updatedByProfileId: record.actor.profileId,
  }).returning({ draftId: workshopAuthoringDrafts.draftId }));
  if (!createdDraft) {
    throw new Error('Rejected revision Draft insert returned no row');
  }

  const [transferredAllocation] = yield* awaitPort(transaction.update(
    workshopUnpublishedQuotaAllocations,
  ).set({
    workItemId: createdWorkflow.workItemId,
    contentBytes: lockedPackage.packageType === 'mod' ? encodedDraft.payloadBytes : 0,
    updatedAt: new Date(),
  }).where(and(
    eq(
      workshopUnpublishedQuotaAllocations.packageRecordId,
      lockedPackage.packageRecordId,
    ),
    eq(workshopUnpublishedQuotaAllocations.workItemId, sourceWorkflow.workItemId),
  )).returning({
    packageRecordId: workshopUnpublishedQuotaAllocations.packageRecordId,
  }));
  if (!transferredAllocation) {
    throw new Error('Rejected revision quota allocation transfer returned no row');
  }

  if (privateSources.length > 0) {
    yield* awaitPort(transaction.insert(workshopDraftPrivateImageReferences).values(
      privateSources.map((source) => ({
        draftId: createdDraft.draftId,
        assetId: source.assetId,
        privateObjectId: source.privateObjectId,
        packageRecordId: lockedPackage.packageRecordId,
      })),
    ));
  }

  // The revision binds the submission's Regex/script resources by reference;
  // the submission keeps its own bindings.
  yield* syncDraftEntryContentReferences(transaction, {
    draftId: createdDraft.draftId,
    packageRecordId: lockedPackage.packageRecordId,
    before: new Map(),
    after: collectDraftEntryContentSources(projectedDraft),
  });

  return success({
    revisedFromSubmissionId: submission.submissionId,
    packageRecordId: lockedPackage.packageRecordId,
    workItemId: createdWorkflow.workItemId,
    draftId: createdDraft.draftId,
    revision: 0,
    createdAt: createdWorkflow.createdAt.toISOString(),
  }, true);
});

/**
 * Atomically restores one editable Draft from an immutable rejected submission.
 * A nested transaction contains database-trigger failures so callers receive a
 * safe infrastructure outcome without leaving their request transaction aborted.
 */
export const createDraftFromRejectedSubmission: CreateDraftFromRejectedSubmission = (
  transaction,
  record,
) => runPromise(inTransaction(transaction, (savepoint) => (
  createDraftFromRejectedSubmissionInSavepoint(savepoint, record)
)).pipe(
  Effect.catch((cause) => Effect.succeed(failure('REJECTED_REVISION_INFRASTRUCTURE_FAILED', cause))),
));

const reviewReadPersistence = createDrizzleWorkshopReviewReadPersistence();

/**
 * Authoring owns the rejected-submission-to-Draft mutation, including its
 * author-visible CAS token. Review contributes only the immutable rejection read.
 */
export function createAuthorRejectedRevision(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: CreateAuthorRejectedRevisionRequestCommandV1,
  generateId: () => string = uuidV7,
) {
  return runPromise(Effect.gen(function* () {
    const rejection = yield* readReviewSubmissionRejection(
      reviewReadPersistence,
      actor,
      transaction,
      command.submissionId,
    );
    if (!authorRejectionCasTokenMatches(rejection, command.revisionCasToken)) {
      throw reviewFailure(
        'REVIEW_REVISION_CONFLICT',
        'The author rejection CAS token is stale',
      );
    }
    const created = yield* awaitPort(createDraftFromRejectedSubmission(transaction, {
      actor,
      submissionId: command.submissionId,
      expectedSnapshotHash: rejection.snapshotHash,
      workItemId: generateId(),
      draftId: generateId(),
    }));
    if (!created.ok) {
      const code = created.code;
      if (code === 'SUBMISSION_NOT_FOUND') {
        throw reviewFailure('SUBMISSION_NOT_FOUND');
      }
      if (code === 'SUBMISSION_SNAPSHOT_CONFLICT') {
        throw reviewFailure('SUBMISSION_SNAPSHOT_CONFLICT');
      }
      if (code === 'REJECTED_REVISION_FORBIDDEN') {
        throw reviewFailure('SUBMISSION_NOT_FOUND');
      }
      if (
        code === 'SUBMISSION_NOT_REJECTED'
        || code === 'REJECTED_REVISION_CONFLICT'
        || code === 'MUTABLE_DRAFT_QUOTA_EXCEEDED'
      ) {
        throw reviewFailure('REVIEW_REVISION_CONFLICT');
      }
      throw reviewFailure(
        code === 'SUBMISSION_DATA_INVALID'
          ? 'REVIEW_DATA_INTEGRITY_FAILED'
          : 'REVIEW_INFRASTRUCTURE_FAILED',
        undefined, { cause: created.cause },
      );
    }
    return Object.freeze({
      value: projectAuthorRejectedRevisionTransport(
        rejectedRevisionReadModelSchemaV1.parse({
          ...created.value,
          reason: rejection.reason,
          feedback: rejection.feedback,
        }),
      ),
      changed: created.changed,
    });
  }));
}
