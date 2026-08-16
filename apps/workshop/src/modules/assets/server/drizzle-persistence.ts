import 'server-only';

import {
  normalizedPrivateImageMetadataSchemaV2,
  WORKSHOP_ASSET_IMAGE_NORMALIZER_VERSION,
  WORKSHOP_COVER_ASSET_PATH,
  WORKSHOP_COVER_IMAGE_NORMALIZER_VERSION,
  WORKSHOP_IMAGE_NORMALIZATION_ACCOUNT_CONCURRENCY,
  WORKSHOP_IMAGE_NORMALIZATION_GLOBAL_CONCURRENCY,
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES,
  WorkshopImageError,
  workshopImageUploadPurposeSchema,
  workshopSourceImageMediaTypeSchema,
  type WorkshopImageErrorCode,
} from '@/modules/assets/domain';
import {
  readMaterializedAuthoringDraft,
} from '@/modules/content/server/drizzle-draft-slices';
import {
  hasWorkshopPackageMutationCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import {
  scheduleAssetExpiryCleanup,
  scheduleAssetGcCleanup,
} from '@/modules/cleanup/server';
import type { ServerOwnedBlobPathname } from '@/platform/blob';
import {
  workshopAuthoringDrafts,
  workshopDraftPrivateImageReferences,
  workshopImageNormalizationPermits,
  workshopImageUploadIntents,
  workshopPackageVersionWorkflows,
  workshopPackageReleaseAssetLineage,
  workshopPackages,
  workshopPrivateImageObjects,
  workshopProfileUsage,
  workshopSubmissionPrivateImageReferences,
  workshopSubmissions,
} from '@/platform/database/schema';
import {
  and,
  asc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lte,
  or,
  sql,
} from 'drizzle-orm';

import type { WorkshopImageDraftUpdatePort } from './draft-update-port';
import type {
  AttachImageRecord,
  BeginImageUploadRecord,
  CancelImageUploadRecord,
  ClaimExpiredUploadRecord,
  ClaimPrivateImageGcRecord,
  DraftAssetPreviewDescriptor,
  ExpiredUploadCleanup,
  ExpiredUploadClaimResult,
  NormalizeImageClaim,
  PersistedAttachedImage,
  PersistedPrivateImageObject,
  PersistedUploadIntent,
  PlanNormalizedImageRecord,
  PrivateImageGcClaim,
  PrivateImageGcClaimResult,
  PrivateImagePreviewDescriptor,
  ReadyImageClaim,
  RecordUploadCallbackRecord,
  ReservedImageClaim,
  UploadCallbackDescriptor,
  WorkshopImageAssetPersistence,
  WorkshopImagePersistenceFailure,
  WorkshopImagePersistenceResult,
} from './persistence';
import {
  WORKSHOP_ABANDONING_IMAGE_QUIESCENCE_MS,
  WORKSHOP_LATE_WRITE_RECONCILIATION_MS,
  WORKSHOP_PRIVATE_IMAGE_ORPHAN_GRACE_MS,
} from './retention-policy';

type PackageType = 'dlc' | 'mod';

const failure = (code: WorkshopImageErrorCode): WorkshopImagePersistenceFailure => ({
  ok: false,
  code,
});

function success<Value>(value: Value): WorkshopImagePersistenceResult<Value> {
  return { ok: true, value };
}

function asServerOwnedPathname(pathname: string): ServerOwnedBlobPathname {
  // Every pathname read here has already passed a database path invariant.
  return pathname as ServerOwnedBlobPathname;
}

type PrivateAssetPreviewSource = Pick<
  typeof workshopPrivateImageObjects.$inferSelect,
  | 'pathname'
  | 'blobId'
  | 'sha256'
  | 'mimeType'
  | 'width'
  | 'height'
  | 'byteLength'
  | 'etag'
>;

function projectPrivateAssetPreview(
  source: PrivateAssetPreviewSource,
): DraftAssetPreviewDescriptor | null {
  if (source.mimeType !== 'image/webp' || source.etag === null) return null;
  return Object.freeze({
    store: 'private' as const,
    pathname: asServerOwnedPathname(source.pathname),
    blobId: source.blobId,
    sha256: source.sha256,
    mimeType: 'image/webp' as const,
    width: source.width,
    height: source.height,
    byteLength: source.byteLength,
    etag: source.etag,
  } satisfies DraftAssetPreviewDescriptor);
}

type EditableDraftScope = Readonly<{
  packageRecordId: string;
  packageType: PackageType;
  ownerProfileId: string | null;
}>;

type AfterPackageLock = () => Promise<boolean>;

async function lockEditableDraftScope(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
  afterPackageLock?: AfterPackageLock,
): Promise<EditableDraftScope | null> {
  const [lookup] = await transaction
    .select({
      packageRecordId: workshopPackages.packageRecordId,
      packageType: workshopPackages.type,
      ownerProfileId: workshopPackages.ownerProfileId,
      workItemId: workshopPackageVersionWorkflows.workItemId,
    })
    .from(workshopAuthoringDrafts)
    .innerJoin(
      workshopPackageVersionWorkflows,
      eq(workshopPackageVersionWorkflows.workItemId, workshopAuthoringDrafts.workItemId),
    )
    .innerJoin(
      workshopPackages,
      eq(workshopPackages.packageRecordId, workshopPackageVersionWorkflows.packageRecordId),
    )
    .where(eq(workshopAuthoringDrafts.draftId, draftId))
    .limit(1);
  if (!lookup) return null;
  const [lockedPackage] = await transaction
    .select({
      packageRecordId: workshopPackages.packageRecordId,
      packageType: workshopPackages.type,
      ownerProfileId: workshopPackages.ownerProfileId,
    })
    .from(workshopPackages)
    .where(and(
      eq(workshopPackages.packageRecordId, lookup.packageRecordId),
      isNull(workshopPackages.deletedAt),
    ))
    .for('update');
  if (
    !lockedPackage
    || !hasWorkshopPackageMutationCapability(
      actor,
      lockedPackage.packageType,
      lockedPackage.ownerProfileId,
      'edit_owned_mod',
    )
  ) {
    return null;
  }
  if (afterPackageLock && !await afterPackageLock()) return null;
  const [workflow] = await transaction
    .select({ workItemId: workshopPackageVersionWorkflows.workItemId })
    .from(workshopPackageVersionWorkflows)
    .where(and(
      eq(workshopPackageVersionWorkflows.workItemId, lookup.workItemId),
      eq(workshopPackageVersionWorkflows.packageRecordId, lockedPackage.packageRecordId),
      eq(workshopPackageVersionWorkflows.status, 'draft'),
    ))
    .for('update');
  if (!workflow) return null;
  const [draft] = await transaction
    .select({ draftId: workshopAuthoringDrafts.draftId })
    .from(workshopAuthoringDrafts)
    .where(and(
      eq(workshopAuthoringDrafts.draftId, draftId),
      eq(workshopAuthoringDrafts.workItemId, workflow.workItemId),
      isNull(workshopAuthoringDrafts.frozenAt),
    ))
    .for('update');
  if (!draft) return null;
  return {
    packageRecordId: lockedPackage.packageRecordId,
    packageType: lockedPackage.packageType,
    ownerProfileId: lockedPackage.ownerProfileId,
  };
}

type UploadIntentRow = typeof workshopImageUploadIntents.$inferSelect;
type PrivateObjectRow = typeof workshopPrivateImageObjects.$inferSelect;
type NormalizationPermitRow = typeof workshopImageNormalizationPermits.$inferSelect;

function mapIntent(row: UploadIntentRow): PersistedUploadIntent | null {
  if (row.packageRecordId === null || row.draftId === null) return null;
  return Object.freeze({
    uploadIntentId: row.uploadIntentId,
    privateObjectId: row.privateObjectId,
    ownerProfileId: row.ownerProfileId,
    packageRecordId: row.packageRecordId,
    draftId: row.draftId,
    environment: row.environment,
    quarantinePathname: asServerOwnedPathname(row.quarantinePathname),
    purpose: workshopImageUploadPurposeSchema.parse(row.purpose),
    declaredByteLength: row.declaredByteLength,
    reservedBytes: row.reservedBytes,
    uploadTokenExpiresAt: row.uploadTokenExpiresAt,
    expiresAt: row.expiresAt,
  });
}

function mapPrivateObject(row: PrivateObjectRow): PersistedPrivateImageObject {
  const metadata = normalizedPrivateImageMetadataSchemaV2.parse({
    normalizerVersion: row.normalizerVersion,
    blobId: row.blobId,
    sha256: row.sha256,
    mimeType: row.mimeType,
    width: row.width,
    height: row.height,
    byteLength: row.byteLength,
    blurDataURL: row.blurDataUrl,
  });
  if (row.packageRecordId === null) {
    throw new WorkshopImageError(
      'PRIVATE_IMAGE_NOT_AVAILABLE',
      'The private image no longer belongs to a Workshop package',
    );
  }
  return Object.freeze({
    privateObjectId: row.privateObjectId,
    sourceUploadIntentId: row.sourceUploadIntentId,
    ownerProfileId: row.ownerProfileId,
    packageRecordId: row.packageRecordId,
    environment: row.environment,
    state: row.state,
    pathname: asServerOwnedPathname(row.pathname),
    blobUrl: row.blobUrl,
    etag: row.etag,
    metadata: Object.freeze(metadata),
    referenceCount: row.referenceCount,
    quotaReleasedAt: row.quotaReleasedAt,
  });
}

function exactIntentReplay(
  row: UploadIntentRow,
  record: BeginImageUploadRecord,
  packageRecordId: string,
): boolean {
  return row.ownerProfileId === record.actor.profileId
    && row.clientRequestId === record.clientRequestId
    && row.packageRecordId === packageRecordId
    && row.draftId === record.draftId
    && row.environment === record.environment
    && row.purpose === record.purpose
    && row.declaredByteLength === record.declaredByteLength
    && row.reservedBytes === record.reservedBytes;
}

function sameCallbackMetadata(
  row: UploadIntentRow,
  record: RecordUploadCallbackRecord,
): boolean {
  return row.quarantinePathname === record.metadata.pathname
    && row.uploadedByteLength === record.metadata.byteLength
    && row.uploadedContentType === record.metadata.contentType
    && row.uploadedEtag === record.metadata.etag;
}

function sameObjectPlan(
  object: PersistedPrivateImageObject,
  record: PlanNormalizedImageRecord,
): boolean {
  return object.sourceUploadIntentId === record.claim.uploadIntentId
    && object.privateObjectId === record.claim.privateObjectId
    && object.ownerProfileId === record.claim.ownerProfileId
    && object.packageRecordId === record.claim.packageRecordId
    && object.environment === record.claim.environment
    && object.pathname === record.pathname
    && object.metadata.normalizerVersion === record.metadata.normalizerVersion
    && object.metadata.blobId === record.metadata.blobId
    && object.metadata.sha256 === record.metadata.sha256
    && object.metadata.mimeType === record.metadata.mimeType
    && object.metadata.width === record.metadata.width
    && object.metadata.height === record.metadata.height
    && object.metadata.byteLength === record.metadata.byteLength
    && object.metadata.blurDataURL === record.metadata.blurDataURL;
}

async function lockClaimLineage(
  transaction: WorkshopDatabaseTransaction,
  claim: NormalizeImageClaim,
  afterPackageLock?: AfterPackageLock,
): Promise<boolean> {
  const [lockedPackage] = await transaction
    .select({ packageRecordId: workshopPackages.packageRecordId })
    .from(workshopPackages)
    .where(and(
      eq(workshopPackages.packageRecordId, claim.packageRecordId),
      isNull(workshopPackages.deletedAt),
    ))
    .for('update');
  if (!lockedPackage) return false;
  if (afterPackageLock && !await afterPackageLock()) return false;
  const [workflow] = await transaction
    .select({ workItemId: workshopPackageVersionWorkflows.workItemId })
    .from(workshopPackageVersionWorkflows)
    .innerJoin(
      workshopAuthoringDrafts,
      eq(workshopAuthoringDrafts.workItemId, workshopPackageVersionWorkflows.workItemId),
    )
    .where(and(
      eq(workshopPackageVersionWorkflows.packageRecordId, claim.packageRecordId),
      eq(workshopPackageVersionWorkflows.status, 'draft'),
      eq(workshopAuthoringDrafts.draftId, claim.draftId),
      isNull(workshopAuthoringDrafts.frozenAt),
    ))
    .for('update', { of: workshopPackageVersionWorkflows });
  if (!workflow) return false;
  const [draft] = await transaction
    .select({ draftId: workshopAuthoringDrafts.draftId })
    .from(workshopAuthoringDrafts)
    .where(and(
      eq(workshopAuthoringDrafts.draftId, claim.draftId),
      eq(workshopAuthoringDrafts.workItemId, workflow.workItemId),
      isNull(workshopAuthoringDrafts.frozenAt),
    ))
    .for('update');
  return draft !== undefined;
}

async function lockClaimIntent(
  transaction: WorkshopDatabaseTransaction,
  claim: NormalizeImageClaim,
  lineageAlreadyLocked = false,
  validAt?: Date,
): Promise<UploadIntentRow | null> {
  if (!lineageAlreadyLocked && !await lockClaimLineage(transaction, claim)) return null;
  const [intent] = await transaction
    .select()
    .from(workshopImageUploadIntents)
    .where(and(
      eq(workshopImageUploadIntents.uploadIntentId, claim.uploadIntentId),
      eq(workshopImageUploadIntents.privateObjectId, claim.privateObjectId),
      eq(workshopImageUploadIntents.ownerProfileId, claim.ownerProfileId),
      eq(workshopImageUploadIntents.packageRecordId, claim.packageRecordId),
      eq(workshopImageUploadIntents.draftId, claim.draftId),
      eq(workshopImageUploadIntents.environment, claim.environment),
      eq(workshopImageUploadIntents.state, 'processing'),
      eq(workshopImageUploadIntents.leaseId, claim.leaseId),
      ...(validAt === undefined
        ? []
        : [
            gt(workshopImageUploadIntents.leaseExpiresAt, validAt),
            sql`${workshopImageUploadIntents.leaseExpiresAt} > current_timestamp`,
            gt(workshopImageUploadIntents.expiresAt, validAt),
            sql`${workshopImageUploadIntents.expiresAt} > current_timestamp`,
          ]),
    ))
    .for('update');
  return intent ?? null;
}

async function lockNormalizationPermit(
  transaction: WorkshopDatabaseTransaction,
  claim: NormalizeImageClaim,
  validAt?: Date,
): Promise<NormalizationPermitRow | null> {
  const [permit] = await transaction
    .select()
    .from(workshopImageNormalizationPermits)
    .where(and(
      eq(workshopImageNormalizationPermits.permitId, claim.leaseId),
      eq(workshopImageNormalizationPermits.uploadIntentId, claim.uploadIntentId),
      eq(workshopImageNormalizationPermits.ownerProfileId, claim.ownerProfileId),
      eq(workshopImageNormalizationPermits.environment, claim.environment),
      ...(validAt === undefined
        ? []
        : [
            gt(workshopImageNormalizationPermits.expiresAt, validAt),
            sql`${workshopImageNormalizationPermits.expiresAt} > current_timestamp`,
          ]),
    ))
    .for('update');
  return permit ?? null;
}

function firstOpenSlot(occupied: ReadonlySet<number>, maximum: number): number | null {
  for (let slot = 1; slot <= maximum; slot += 1) {
    if (!occupied.has(slot)) return slot;
  }
  return null;
}

async function acquireNormalizationPermit(
  transaction: WorkshopDatabaseTransaction,
  intent: UploadIntentRow,
  record: Readonly<{
    leaseId: string;
    claimedAt: Date;
    leaseExpiresAt: Date;
  }>,
): Promise<boolean> {
  // Capacity must recover after process death without requiring the abandoned
  // intent itself to be retried. Final writes remain fenced by the exact lease.
  await transaction.delete(workshopImageNormalizationPermits).where(or(
    lte(workshopImageNormalizationPermits.expiresAt, record.claimedAt),
    sql`${workshopImageNormalizationPermits.expiresAt} <= current_timestamp`,
  ));

  // A conflicting insert can race after the capacity snapshot. The fixed,
  // tiny slot set makes a bounded retry cheaper and clearer than a counter
  // ledger, while unique constraints remain the authoritative admission gate.
  for (
    let attempt = 0;
    attempt <= WORKSHOP_IMAGE_NORMALIZATION_GLOBAL_CONCURRENCY;
    attempt += 1
  ) {
    const occupied = await transaction
      .select({
        ownerProfileId: workshopImageNormalizationPermits.ownerProfileId,
        globalSlot: workshopImageNormalizationPermits.globalSlot,
        ownerSlot: workshopImageNormalizationPermits.ownerSlot,
      })
      .from(workshopImageNormalizationPermits)
      .where(eq(workshopImageNormalizationPermits.environment, intent.environment));
    const globalSlot = firstOpenSlot(
      new Set(occupied.map((permit) => permit.globalSlot)),
      WORKSHOP_IMAGE_NORMALIZATION_GLOBAL_CONCURRENCY,
    );
    const ownerSlot = firstOpenSlot(
      new Set(occupied
        .filter((permit) => permit.ownerProfileId === intent.ownerProfileId)
        .map((permit) => permit.ownerSlot)),
      WORKSHOP_IMAGE_NORMALIZATION_ACCOUNT_CONCURRENCY,
    );
    if (globalSlot === null || ownerSlot === null) return false;

    const [inserted] = await transaction.insert(workshopImageNormalizationPermits).values({
      permitId: record.leaseId,
      uploadIntentId: intent.uploadIntentId,
      ownerProfileId: intent.ownerProfileId,
      environment: intent.environment,
      globalSlot,
      ownerSlot,
      acquiredAt: record.claimedAt,
      expiresAt: record.leaseExpiresAt,
    }).onConflictDoNothing().returning({
      permitId: workshopImageNormalizationPermits.permitId,
    });
    if (inserted) return true;
  }
  return false;
}

async function lockUsage(
  transaction: WorkshopDatabaseTransaction,
  profileId: string,
) {
  const [usage] = await transaction
    .select({
      unpublishedPrivateBlobBytes: workshopProfileUsage.unpublishedPrivateBlobBytes,
      privateBlobReservedBytes: workshopProfileUsage.privateBlobReservedBytes,
    })
    .from(workshopProfileUsage)
    .where(eq(workshopProfileUsage.profileId, profileId))
    .for('update');
  return usage;
}

type LockedUsageLedger = Readonly<{
  profileId: string;
  unpublishedPrivateBlobBytes: number;
  privateBlobReservedBytes: number;
}>;

async function lockUsageLedgers(
  transaction: WorkshopDatabaseTransaction,
  profileIds: readonly string[],
): Promise<Map<string, LockedUsageLedger>> {
  const sortedProfileIds = [...new Set(profileIds)].sort();
  if (sortedProfileIds.length === 0) return new Map();
  const usages = await transaction
    .select({
      profileId: workshopProfileUsage.profileId,
      unpublishedPrivateBlobBytes: workshopProfileUsage.unpublishedPrivateBlobBytes,
      privateBlobReservedBytes: workshopProfileUsage.privateBlobReservedBytes,
    })
    .from(workshopProfileUsage)
    .where(inArray(workshopProfileUsage.profileId, sortedProfileIds))
    .orderBy(asc(workshopProfileUsage.profileId))
    .for('update');
  return new Map(usages.map((usage) => [usage.profileId, usage]));
}

/** Shared maintenance order: package rows, then all owner usage rows in lexical order. */
async function lockMaintenanceLedgers(
  transaction: WorkshopDatabaseTransaction,
  packageRecordIds: readonly string[],
  profileIds: readonly string[],
): Promise<Map<string, LockedUsageLedger>> {
  const sortedPackageIds = [...new Set(packageRecordIds)].sort();
  if (sortedPackageIds.length > 0) {
    await transaction
      .select({ packageRecordId: workshopPackages.packageRecordId })
      .from(workshopPackages)
      .where(inArray(workshopPackages.packageRecordId, sortedPackageIds))
      .orderBy(asc(workshopPackages.packageRecordId))
      .for('update');
  }
  return lockUsageLedgers(transaction, profileIds);
}

function updateLockedUsage(
  ledgers: Map<string, LockedUsageLedger>,
  profileId: string,
  next: Omit<LockedUsageLedger, 'profileId'>,
): void {
  ledgers.set(profileId, Object.freeze({ profileId, ...next }));
}

function earlierDate(left: Date | null, right: Date | null): Date | null {
  if (left === null) return right;
  if (right === null) return left;
  return left <= right ? left : right;
}

function laterDate(left: Date, right: Date): Date {
  return left >= right ? left : right;
}

function uploadCleanupDueAt(intent: UploadIntentRow): Date | null {
  switch (intent.state) {
    case 'reserved':
    case 'uploaded':
    case 'processing':
      return intent.expiresAt;
    case 'ready':
      return intent.rawReconciledAt === null
        ? earlierDate(intent.expiresAt, intent.cleanupNextAttemptAt)
        : intent.expiresAt;
    case 'attached':
    case 'failed':
    case 'expired':
      return intent.rawReconciledAt === null ? intent.cleanupNextAttemptAt : null;
  }
}

function classifyExpiredUpload(
  intent: UploadIntentRow,
  record: ClaimExpiredUploadRecord,
): Exclude<ExpiredUploadClaimResult, Readonly<{ status: 'claimed' | 'completed' }>>
  | Readonly<{ status: 'due' }> {
  if (intent.environment !== record.environment) return Object.freeze({ status: 'terminal' });
  const dueAt = uploadCleanupDueAt(intent);
  if (dueAt === null) return Object.freeze({ status: 'terminal' });
  if (dueAt > record.now) return Object.freeze({ status: 'not_due', retryAt: dueAt });
  if (
    intent.state === 'processing'
    && intent.leaseExpiresAt !== null
    && intent.leaseExpiresAt > record.now
  ) {
    return Object.freeze({ status: 'lease_held', retryAt: intent.leaseExpiresAt });
  }
  if (
    intent.cleanupLeaseExpiresAt !== null
    && intent.cleanupLeaseExpiresAt > record.now
  ) {
    return Object.freeze({ status: 'lease_held', retryAt: intent.cleanupLeaseExpiresAt });
  }
  return Object.freeze({ status: 'due' });
}

function classifyPrivateImageGc(
  object: PrivateObjectRow,
  record: ClaimPrivateImageGcRecord,
): Exclude<PrivateImageGcClaimResult, Readonly<{ status: 'claimed' }>>
  | Readonly<{ status: 'due' }>
  | Readonly<{ status: 'awaiting_quota' }> {
  if (
    object.environment !== record.environment
    || object.referenceCount !== 0
    || object.state === 'planned'
    || object.state === 'deleted'
    || (object.state === 'abandoned' && object.reconciledAt !== null)
  ) {
    return Object.freeze({ status: 'terminal' });
  }
  if (
    object.deleteLeaseExpiresAt !== null
    && object.deleteLeaseExpiresAt > record.now
  ) {
    return Object.freeze({ status: 'lease_held', retryAt: object.deleteLeaseExpiresAt });
  }
  if (object.state === 'active') {
    if (object.unreferencedAt === null) return Object.freeze({ status: 'terminal' });
    const dueAt = new Date(
      object.unreferencedAt.getTime() + WORKSHOP_PRIVATE_IMAGE_ORPHAN_GRACE_MS,
    );
    if (dueAt > record.now) return Object.freeze({ status: 'not_due', retryAt: dueAt });
    return object.quotaReleasedAt === null
      ? Object.freeze({ status: 'awaiting_quota' })
      : Object.freeze({ status: 'due' });
  }
  if (object.deleteNextAttemptAt === null || object.pendingDeleteAt === null) {
    return Object.freeze({ status: 'terminal' });
  }
  const dueAt = object.state === 'abandoning'
    ? laterDate(
        object.deleteNextAttemptAt,
        new Date(
          object.pendingDeleteAt.getTime() + WORKSHOP_ABANDONING_IMAGE_QUIESCENCE_MS,
        ),
      )
    : object.deleteNextAttemptAt;
  return dueAt > record.now
    ? Object.freeze({ status: 'not_due', retryAt: dueAt })
    : Object.freeze({ status: 'due' });
}

function mapReadyClaim(
  intent: UploadIntentRow,
  object: PrivateObjectRow | undefined,
): WorkshopImagePersistenceResult<ReadyImageClaim> {
  if (!object || object.state !== 'active' || object.quotaReleasedAt !== null) {
    return failure('PRIVATE_IMAGE_NOT_AVAILABLE');
  }
  const purpose = workshopImageUploadPurposeSchema.safeParse(intent.purpose);
  if (!purpose.success) return failure('UPLOAD_INTENT_STATE_CONFLICT');
  const metadata = mapPrivateObject(object).metadata;
  const expectedNormalizerVersion = purpose.data === 'cover'
    ? WORKSHOP_COVER_IMAGE_NORMALIZER_VERSION
    : WORKSHOP_ASSET_IMAGE_NORMALIZER_VERSION;
  if (metadata.normalizerVersion !== expectedNormalizerVersion) {
    return failure('UPLOAD_INTENT_STATE_CONFLICT');
  }
  return success(Object.freeze({
    kind: 'ready' as const,
    uploadIntentId: intent.uploadIntentId,
    metadata,
  }));
}

function mapAuthoringFailure(
  code: string,
): WorkshopImagePersistenceFailure {
  if (code === 'DRAFT_REVISION_CONFLICT') return failure('DRAFT_REVISION_CONFLICT');
  if (code === 'PROFILE_USAGE_NOT_FOUND') return failure('PRIVATE_IMAGE_NOT_AVAILABLE');
  return failure('DRAFT_NOT_EDITABLE');
}

type PrivateImageReferenceOwner = Readonly<{
  privateObjectId: string;
  ownerProfileId: string;
}>;

function hasSameReferenceOwner(
  preliminary: PrivateImageReferenceOwner | undefined,
  locked: PrivateImageReferenceOwner | undefined,
): boolean {
  if (!preliminary || !locked) return preliminary === locked;
  return preliminary.privateObjectId === locked.privateObjectId
    && preliminary.ownerProfileId === locked.ownerProfileId;
}

async function readAttachmentReplay(
  transaction: WorkshopDatabaseTransaction,
  record: AttachImageRecord,
): Promise<WorkshopImagePersistenceResult<PersistedAttachedImage> | null> {
  const [intent] = await transaction
    .select({
      state: workshopImageUploadIntents.state,
      draftId: workshopImageUploadIntents.draftId,
      attachmentFingerprint: workshopImageUploadIntents.attachmentFingerprint,
      attachedAssetId: workshopImageUploadIntents.attachedAssetId,
      attachedDraftRevision: workshopImageUploadIntents.attachedDraftRevision,
    })
    .from(workshopImageUploadIntents)
    .where(and(
      eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
      eq(workshopImageUploadIntents.ownerProfileId, record.actor.profileId),
      eq(workshopImageUploadIntents.environment, record.environment),
    ));
  if (!intent || intent.state !== 'attached') return null;
  if (
    intent.draftId !== record.draftId
    || intent.attachmentFingerprint !== record.mutationFingerprint
    || intent.attachedAssetId === null
    || intent.attachedDraftRevision === null
  ) {
    return failure('UPLOAD_INTENT_STATE_CONFLICT');
  }
  return success(Object.freeze({
    attachment: Object.freeze({
      draftId: record.draftId,
      assetId: `asset_${intent.attachedAssetId}`,
      revision: intent.attachedDraftRevision,
    }),
    gcOutboxId: null,
  }));
}

export function createDrizzleWorkshopImageAssetPersistence(
  draftUpdates: WorkshopImageDraftUpdatePort,
): WorkshopImageAssetPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    async beginUpload(transaction, record) {
      let usage: Awaited<ReturnType<typeof lockUsage>> | undefined;
      const scope = await lockEditableDraftScope(
        transaction,
        record.actor,
        record.draftId,
        async () => {
          usage = await lockUsage(transaction, record.actor.profileId);
          return usage !== undefined;
        },
      );
      if (!scope || !usage) return failure('DRAFT_NOT_EDITABLE');

      const [existing] = await transaction
        .select()
        .from(workshopImageUploadIntents)
        .where(and(
          eq(workshopImageUploadIntents.ownerProfileId, record.actor.profileId),
          eq(workshopImageUploadIntents.clientRequestId, record.clientRequestId),
        ))
        .for('update');
      if (existing) {
        const mapped = mapIntent(existing);
        if (
          mapped
          && existing.state === 'reserved'
          && existing.expiresAt > record.createdAt
          && exactIntentReplay(existing, record, scope.packageRecordId)
        ) {
          return success(Object.freeze({
            intent: mapped,
            expiryOutboxId: null,
          }));
        }
        return failure('UPLOAD_INTENT_STATE_CONFLICT');
      }

      if (
        usage.unpublishedPrivateBlobBytes
          + usage.privateBlobReservedBytes
          + record.reservedBytes
        > WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES
      ) {
        return failure('PRIVATE_BLOB_QUOTA_EXCEEDED');
      }

      await transaction.insert(workshopImageUploadIntents).values({
        uploadIntentId: record.uploadIntentId,
        clientRequestId: record.clientRequestId,
        ownerProfileId: record.actor.profileId,
        packageRecordId: scope.packageRecordId,
        draftId: record.draftId,
        environment: record.environment,
        state: 'reserved',
        quarantinePathname: record.quarantinePathname,
        purpose: record.purpose,
        declaredByteLength: record.declaredByteLength,
        reservedBytes: record.reservedBytes,
        privateObjectId: record.privateObjectId,
        uploadTokenExpiresAt: record.uploadTokenExpiresAt,
        expiresAt: record.expiresAt,
        rawReconcileUntilAt: record.expiresAt,
        createdAt: record.createdAt,
        updatedAt: record.createdAt,
      });
      await transaction.update(workshopProfileUsage).set({
        privateBlobReservedBytes: usage.privateBlobReservedBytes + record.reservedBytes,
        updatedAt: record.createdAt,
      }).where(eq(workshopProfileUsage.profileId, record.actor.profileId));
      const expiryHandoff = await scheduleAssetExpiryCleanup(transaction, {
        outboxId: record.expiryOutboxId,
        uploadIntentId: record.uploadIntentId,
        availableAt: new Date(Math.min(
          record.expiresAt.getTime(),
          record.uploadTokenExpiresAt.getTime() + WORKSHOP_ABANDONING_IMAGE_QUIESCENCE_MS,
        )),
      });
      if (!expiryHandoff.created) {
        throw new Error('New Workshop upload collided with an existing expiry handoff');
      }

      const intent = Object.freeze({
        uploadIntentId: record.uploadIntentId,
        privateObjectId: record.privateObjectId,
        ownerProfileId: record.actor.profileId,
        packageRecordId: scope.packageRecordId,
        draftId: record.draftId,
        environment: record.environment,
        quarantinePathname: record.quarantinePathname,
        purpose: record.purpose,
        declaredByteLength: record.declaredByteLength,
        reservedBytes: record.reservedBytes,
        uploadTokenExpiresAt: record.uploadTokenExpiresAt,
        expiresAt: record.expiresAt,
      });
      return success(Object.freeze({
        intent,
        expiryOutboxId: expiryHandoff.outboxId,
      }));
    },

    async authorizeUpload(transaction, record) {
      const [preliminaryIntent] = await transaction
        .select()
        .from(workshopImageUploadIntents)
        .where(and(
          eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
          eq(workshopImageUploadIntents.ownerProfileId, record.actor.profileId),
          eq(workshopImageUploadIntents.environment, record.environment),
        ));
      if (!preliminaryIntent) return failure('UPLOAD_INTENT_NOT_FOUND');
      if (preliminaryIntent.packageRecordId === null || preliminaryIntent.draftId === null) {
        return failure('DRAFT_NOT_EDITABLE');
      }
      const intentDraftId = preliminaryIntent.draftId;
      const intentPackageRecordId = preliminaryIntent.packageRecordId;
      const scope = await lockEditableDraftScope(
        transaction,
        record.actor,
        intentDraftId,
      );
      if (!scope || scope.packageRecordId !== intentPackageRecordId) {
        return failure('DRAFT_NOT_EDITABLE');
      }
      const [intent] = await transaction
        .select()
        .from(workshopImageUploadIntents)
        .where(and(
          eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
          eq(workshopImageUploadIntents.ownerProfileId, record.actor.profileId),
          eq(workshopImageUploadIntents.environment, record.environment),
          eq(workshopImageUploadIntents.packageRecordId, scope.packageRecordId),
          eq(workshopImageUploadIntents.draftId, intentDraftId),
        ))
        .for('update');
      if (!intent) return failure('DRAFT_NOT_EDITABLE');
      if (
        intent.expiresAt <= record.now
        || intent.uploadTokenExpiresAt <= record.now
      ) {
        return failure('UPLOAD_INTENT_EXPIRED');
      }
      if (intent.state !== 'reserved' || intent.quarantinePathname !== record.requestedPathname) {
        return failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      const mapped = mapIntent(intent);
      return mapped ? success(mapped) : failure('DRAFT_NOT_EDITABLE');
    },

    async cancelUpload(transaction, record: CancelImageUploadRecord) {
      const [preliminaryIntent] = await transaction
        .select()
        .from(workshopImageUploadIntents)
        .where(and(
          eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
          eq(workshopImageUploadIntents.ownerProfileId, record.actor.profileId),
          eq(workshopImageUploadIntents.environment, record.environment),
        ));
      if (!preliminaryIntent) return failure('UPLOAD_INTENT_NOT_FOUND');
      const ledgers = await lockMaintenanceLedgers(
        transaction,
        preliminaryIntent.packageRecordId === null ? [] : [preliminaryIntent.packageRecordId],
        [preliminaryIntent.ownerProfileId],
      );
      const [intent] = await transaction
        .select()
        .from(workshopImageUploadIntents)
        .where(and(
          eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
          eq(workshopImageUploadIntents.ownerProfileId, record.actor.profileId),
          eq(workshopImageUploadIntents.environment, record.environment),
        ))
        .for('update');
      if (!intent) return failure('UPLOAD_INTENT_NOT_FOUND');
      if (intent.state === 'expired') {
        if (intent.reservedBytes !== 0 && intent.reservedBytes !== intent.declaredByteLength) {
          return failure('UPLOAD_INTENT_EXPIRED');
        }
        return success(Object.freeze({
          uploadIntentId: intent.uploadIntentId,
          reservationReleaseAfter: intent.rawReconcileUntilAt,
        }));
      }
      if (intent.state !== 'reserved' && intent.state !== 'uploaded') {
        return failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      if (
        intent.reservedBytes
          !== intent.declaredByteLength + WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES
      ) {
        throw new Error('Workshop upload reservation ledger is inconsistent');
      }
      const usage = ledgers.get(intent.ownerProfileId);
      if (
        !usage
        || usage.privateBlobReservedBytes < WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES
      ) {
        throw new Error('Workshop private image usage ledger is inconsistent');
      }
      const cleanupStartsAt = new Date(Math.max(
        record.cancelledAt.getTime(),
        intent.uploadTokenExpiresAt.getTime() + WORKSHOP_ABANDONING_IMAGE_QUIESCENCE_MS,
      ));
      const nextPrivateBlobReservedBytes = usage.privateBlobReservedBytes
        - WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES;
      await transaction.update(workshopProfileUsage).set({
        privateBlobReservedBytes: nextPrivateBlobReservedBytes,
        updatedAt: record.cancelledAt,
      }).where(eq(workshopProfileUsage.profileId, intent.ownerProfileId));
      await transaction.update(workshopImageUploadIntents).set({
        state: 'expired',
        reservedBytes: intent.declaredByteLength,
        expiredAt: record.cancelledAt,
        cleanupNextAttemptAt: cleanupStartsAt,
        updatedAt: record.cancelledAt,
      }).where(and(
        eq(workshopImageUploadIntents.uploadIntentId, intent.uploadIntentId),
        inArray(workshopImageUploadIntents.state, ['reserved', 'uploaded']),
      ));
      return success(Object.freeze({
        uploadIntentId: intent.uploadIntentId,
        reservationReleaseAfter: intent.rawReconcileUntilAt,
      }));
    },

    async getUploadCallbackDescriptor(transaction, environment, uploadIntentId) {
      const [intent] = await transaction
        .select()
        .from(workshopImageUploadIntents)
        .where(and(
          eq(workshopImageUploadIntents.uploadIntentId, uploadIntentId),
          eq(workshopImageUploadIntents.environment, environment),
        ));
      if (!intent) return failure('UPLOAD_INTENT_NOT_FOUND');
      const mapped = mapIntent(intent);
      if (!mapped) return failure('DRAFT_NOT_EDITABLE');
      return success(Object.freeze({
        ...mapped,
        state: intent.state as UploadCallbackDescriptor['state'],
        uploadedByteLength: intent.uploadedByteLength,
        uploadedContentType: intent.uploadedContentType === null
          ? null
          : workshopSourceImageMediaTypeSchema.parse(intent.uploadedContentType),
        uploadedEtag: intent.uploadedEtag,
        rawReconciledAt: intent.rawReconciledAt,
      }));
    },

    async recordUploadCallback(transaction, record) {
      const [preliminaryIntent] = await transaction
        .select()
        .from(workshopImageUploadIntents)
        .where(and(
          eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
          eq(workshopImageUploadIntents.environment, record.environment),
        ));
      if (!preliminaryIntent) return failure('UPLOAD_INTENT_NOT_FOUND');
      if (preliminaryIntent.packageRecordId === null || preliminaryIntent.draftId === null) {
        return failure('DRAFT_NOT_EDITABLE');
      }
      await lockMaintenanceLedgers(
        transaction,
        [preliminaryIntent.packageRecordId],
        [preliminaryIntent.ownerProfileId],
      );
      const [intent] = await transaction
        .select()
        .from(workshopImageUploadIntents)
        .where(and(
          eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
          eq(workshopImageUploadIntents.environment, record.environment),
          eq(
            workshopImageUploadIntents.packageRecordId,
            preliminaryIntent.packageRecordId,
          ),
        ))
        .for('update');
      if (!intent) return failure('UPLOAD_INTENT_NOT_FOUND');
      if (intent.packageRecordId === null || intent.draftId === null) {
        return failure('DRAFT_NOT_EDITABLE');
      }
      if (['ready', 'attached', 'failed', 'expired'].includes(intent.state)) {
        if (
          intent.quarantinePathname !== record.metadata.pathname
          || intent.declaredByteLength !== record.metadata.byteLength
        ) {
          return failure('UPLOAD_DECLARED_SIZE_MISMATCH');
        }
        if (intent.rawReconciledAt !== null) return success(undefined);
        const earliestCleanupAt = new Date(Math.max(
          record.uploadedAt.getTime(),
          intent.uploadTokenExpiresAt.getTime() + WORKSHOP_ABANDONING_IMAGE_QUIESCENCE_MS,
        ));
        const cleanupNextAttemptAt = intent.cleanupNextAttemptAt !== null
          && intent.cleanupNextAttemptAt > earliestCleanupAt
          ? intent.cleanupNextAttemptAt
          : earliestCleanupAt;
        const [reopened] = await transaction.update(workshopImageUploadIntents).set({
          cleanupLeaseId: null,
          cleanupLeaseAcquiredAt: null,
          cleanupLeaseExpiresAt: null,
          cleanupFailureCode: null,
          cleanupNextAttemptAt,
          updatedAt: record.uploadedAt,
        }).where(and(
          eq(workshopImageUploadIntents.uploadIntentId, intent.uploadIntentId),
          eq(workshopImageUploadIntents.state, intent.state),
          isNull(workshopImageUploadIntents.rawReconciledAt),
        )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
        return reopened ? success(undefined) : failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      if (intent.state !== 'reserved') {
        if (
          ['uploaded', 'processing'].includes(intent.state)
          && sameCallbackMetadata(intent, record)
        ) {
          return success(undefined);
        }
        return failure(intent.state === 'expired'
          ? 'UPLOAD_INTENT_EXPIRED'
          : 'UPLOAD_INTENT_STATE_CONFLICT');
      }
      if (
        intent.expiresAt <= record.uploadedAt
        || intent.quarantinePathname !== record.metadata.pathname
        || intent.declaredByteLength !== record.metadata.byteLength
      ) {
        return failure(intent.expiresAt <= record.uploadedAt
          ? 'UPLOAD_INTENT_EXPIRED'
          : 'UPLOAD_DECLARED_SIZE_MISMATCH');
      }
      await transaction.update(workshopImageUploadIntents).set({
        state: 'uploaded',
        uploadedByteLength: record.metadata.byteLength,
        uploadedContentType: record.metadata.contentType,
        uploadedEtag: record.metadata.etag,
        uploadedAt: record.uploadedAt,
        updatedAt: record.uploadedAt,
      }).where(and(
        eq(workshopImageUploadIntents.uploadIntentId, intent.uploadIntentId),
        eq(workshopImageUploadIntents.state, 'reserved'),
      ));
      return success(undefined);
    },

    async claimNormalization(transaction, record) {
      const [preliminaryIntent] = await transaction
        .select()
        .from(workshopImageUploadIntents)
        .where(and(
          eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
          eq(workshopImageUploadIntents.ownerProfileId, record.actor.profileId),
          eq(workshopImageUploadIntents.environment, record.environment),
        ));
      if (!preliminaryIntent) return failure('UPLOAD_INTENT_NOT_FOUND');
      if (preliminaryIntent.packageRecordId === null || preliminaryIntent.draftId === null) {
        return failure('DRAFT_NOT_EDITABLE');
      }
      const intentDraftId = preliminaryIntent.draftId;
      const intentPackageRecordId = preliminaryIntent.packageRecordId;
      const scope = await lockEditableDraftScope(
        transaction,
        record.actor,
        intentDraftId,
      );
      if (!scope || scope.packageRecordId !== intentPackageRecordId) {
        return failure('DRAFT_NOT_EDITABLE');
      }
      const [intent] = await transaction
        .select()
        .from(workshopImageUploadIntents)
        .where(and(
          eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
          eq(workshopImageUploadIntents.ownerProfileId, record.actor.profileId),
          eq(workshopImageUploadIntents.environment, record.environment),
          eq(workshopImageUploadIntents.packageRecordId, scope.packageRecordId),
          eq(workshopImageUploadIntents.draftId, intentDraftId),
        ))
        .for('update');
      if (!intent) return failure('DRAFT_NOT_EDITABLE');
      const [existingObject] = await transaction
        .select()
        .from(workshopPrivateImageObjects)
        .where(eq(workshopPrivateImageObjects.privateObjectId, intent.privateObjectId))
        .for('update');
      if (intent.state === 'ready' || intent.state === 'attached') {
        return mapReadyClaim(intent, existingObject);
      }
      if (intent.expiresAt <= record.claimedAt) return failure('UPLOAD_INTENT_EXPIRED');
      if (intent.state === 'reserved') {
        if (existingObject) return failure('UPLOAD_INTENT_STATE_CONFLICT');
        return success(Object.freeze({
          kind: 'reserved',
          uploadIntentId: intent.uploadIntentId,
          environment: intent.environment,
          quarantinePathname: asServerOwnedPathname(intent.quarantinePathname),
          declaredByteLength: intent.declaredByteLength,
        }) satisfies ReservedImageClaim);
      }
      if (intent.state === 'processing' && intent.leaseExpiresAt! > record.claimedAt) {
        return failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      if (intent.state !== 'uploaded' && intent.state !== 'processing') {
        return failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      if (
        intent.uploadedByteLength === null
        || intent.uploadedContentType === null
        || intent.uploadedEtag === null
      ) {
        return failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      if (
        record.leaseExpiresAt > intent.expiresAt
      ) {
        return failure('UPLOAD_INTENT_EXPIRED');
      }
      if (!await acquireNormalizationPermit(transaction, intent, record)) {
        return failure('NORMALIZATION_CAPACITY_EXCEEDED');
      }
      const [claimed] = await transaction.update(workshopImageUploadIntents).set({
        state: 'processing',
        leaseId: record.leaseId,
        leaseAcquiredAt: record.claimedAt,
        leaseExpiresAt: record.leaseExpiresAt,
        attemptCount: intent.attemptCount + 1,
        updatedAt: record.claimedAt,
      }).where(and(
        eq(workshopImageUploadIntents.uploadIntentId, intent.uploadIntentId),
        eq(workshopImageUploadIntents.state, intent.state),
        ...(intent.leaseId === null
          ? [isNull(workshopImageUploadIntents.leaseId)]
          : [eq(workshopImageUploadIntents.leaseId, intent.leaseId)]),
      )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
      if (!claimed) {
        throw new Error('Workshop normalization permit admission lost its intent lock');
      }

      return success(Object.freeze({
        kind: 'claimed' as const,
        uploadIntentId: intent.uploadIntentId,
        leaseId: record.leaseId,
        ownerProfileId: intent.ownerProfileId,
        packageRecordId: scope.packageRecordId,
        draftId: intentDraftId,
        privateObjectId: intent.privateObjectId,
        environment: intent.environment,
        quarantinePathname: asServerOwnedPathname(intent.quarantinePathname),
        purpose: workshopImageUploadPurposeSchema.parse(intent.purpose),
        declaredByteLength: intent.declaredByteLength,
        uploadedByteLength: intent.uploadedByteLength,
        uploadedContentType: workshopSourceImageMediaTypeSchema.parse(
          intent.uploadedContentType,
        ),
        uploadedEtag: intent.uploadedEtag,
        expiresAt: intent.expiresAt,
        existingObject: existingObject ? mapPrivateObject(existingObject) : null,
      }));
    },

    async planNormalizedImage(transaction, record) {
      if (!await lockClaimIntent(transaction, record.claim, false, record.plannedAt)) {
        return failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      if (!await lockNormalizationPermit(transaction, record.claim, record.plannedAt)) {
        return failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      const [existing] = await transaction
        .select()
        .from(workshopPrivateImageObjects)
        .where(eq(workshopPrivateImageObjects.privateObjectId, record.claim.privateObjectId))
        .for('update');
      if (existing) {
        const mapped = mapPrivateObject(existing);
        return sameObjectPlan(mapped, record)
          ? success(mapped)
          : failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      await transaction.insert(workshopPrivateImageObjects).values({
        privateObjectId: record.claim.privateObjectId,
        sourceUploadIntentId: record.claim.uploadIntentId,
        ownerProfileId: record.claim.ownerProfileId,
        packageRecordId: record.claim.packageRecordId,
        environment: record.claim.environment,
        state: 'planned',
        pathname: record.pathname,
        blobId: record.metadata.blobId,
        sha256: record.metadata.sha256,
        mimeType: record.metadata.mimeType,
        normalizerVersion: record.metadata.normalizerVersion,
        width: record.metadata.width,
        height: record.metadata.height,
        byteLength: record.metadata.byteLength,
        blurDataUrl: record.metadata.blurDataURL,
        createdAt: record.plannedAt,
        updatedAt: record.plannedAt,
      });
      const [planned] = await transaction
        .select()
        .from(workshopPrivateImageObjects)
        .where(eq(workshopPrivateImageObjects.privateObjectId, record.claim.privateObjectId));
      return planned ? success(mapPrivateObject(planned)) : failure('NORMALIZATION_FAILED');
    },

    async renewNormalizationLease(transaction, record) {
      const intent = await lockClaimIntent(
        transaction,
        record.claim,
        false,
        record.renewedAt,
      );
      if (!intent) return failure('UPLOAD_INTENT_STATE_CONFLICT');
      if (!await lockNormalizationPermit(transaction, record.claim, record.renewedAt)) {
        return failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      if (
        intent.expiresAt <= record.renewedAt
        || record.leaseExpiresAt > intent.expiresAt
      ) {
        return failure('UPLOAD_INTENT_EXPIRED');
      }
      const [renewed] = await transaction.update(workshopImageUploadIntents).set({
        leaseAcquiredAt: record.renewedAt,
        leaseExpiresAt: record.leaseExpiresAt,
        updatedAt: record.renewedAt,
      }).where(and(
        eq(workshopImageUploadIntents.uploadIntentId, record.claim.uploadIntentId),
        eq(workshopImageUploadIntents.state, 'processing'),
        eq(workshopImageUploadIntents.leaseId, record.claim.leaseId),
      )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
      if (!renewed) {
        throw new Error('Workshop normalization lease changed while locked');
      }
      const [renewedPermit] = await transaction.update(
        workshopImageNormalizationPermits,
      ).set({
        acquiredAt: record.renewedAt,
        expiresAt: record.leaseExpiresAt,
      }).where(and(
        eq(workshopImageNormalizationPermits.permitId, record.claim.leaseId),
        eq(
          workshopImageNormalizationPermits.uploadIntentId,
          record.claim.uploadIntentId,
        ),
      )).returning({ permitId: workshopImageNormalizationPermits.permitId });
      if (!renewedPermit) {
        throw new Error('Workshop normalization permit changed while locked');
      }
      return success(undefined);
    },

    async releaseNormalization(transaction, record) {
      const [intent] = await transaction
        .select()
        .from(workshopImageUploadIntents)
        .where(and(
          eq(workshopImageUploadIntents.uploadIntentId, record.claim.uploadIntentId),
          eq(workshopImageUploadIntents.privateObjectId, record.claim.privateObjectId),
          eq(workshopImageUploadIntents.ownerProfileId, record.claim.ownerProfileId),
          eq(workshopImageUploadIntents.packageRecordId, record.claim.packageRecordId),
          eq(workshopImageUploadIntents.draftId, record.claim.draftId),
          eq(workshopImageUploadIntents.environment, record.claim.environment),
        ))
        .for('update');
      if (
        intent?.state === 'processing'
        && intent.leaseId === record.claim.leaseId
      ) {
        const [released] = await transaction.update(workshopImageUploadIntents).set({
          state: 'uploaded',
          leaseId: null,
          leaseAcquiredAt: null,
          leaseExpiresAt: null,
          updatedAt: record.releasedAt,
        }).where(and(
          eq(workshopImageUploadIntents.uploadIntentId, record.claim.uploadIntentId),
          eq(workshopImageUploadIntents.state, 'processing'),
          eq(workshopImageUploadIntents.leaseId, record.claim.leaseId),
        )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
        if (!released) {
          throw new Error('Workshop normalization release lost its intent lock');
        }
      }
      await transaction.delete(workshopImageNormalizationPermits).where(and(
        eq(workshopImageNormalizationPermits.permitId, record.claim.leaseId),
        eq(
          workshopImageNormalizationPermits.uploadIntentId,
          record.claim.uploadIntentId,
        ),
        eq(
          workshopImageNormalizationPermits.ownerProfileId,
          record.claim.ownerProfileId,
        ),
        eq(
          workshopImageNormalizationPermits.environment,
          record.claim.environment,
        ),
      ));
    },

    async finalizeNormalization(transaction, record) {
      let usage: Awaited<ReturnType<typeof lockUsage>> | undefined;
      if (!await lockClaimLineage(transaction, record.claim, async () => {
        usage = await lockUsage(transaction, record.claim.ownerProfileId);
        return usage !== undefined;
      })) {
        return failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      if (!usage) return failure('PRIVATE_BLOB_QUOTA_EXCEEDED');
      const intent = await lockClaimIntent(
        transaction,
        record.claim,
        true,
        record.completedAt,
      );
      if (!intent) return failure('UPLOAD_INTENT_STATE_CONFLICT');
      if (!await lockNormalizationPermit(transaction, record.claim, record.completedAt)) {
        return failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      const [object] = await transaction
        .select()
        .from(workshopPrivateImageObjects)
        .where(and(
          eq(workshopPrivateImageObjects.privateObjectId, record.claim.privateObjectId),
          eq(workshopPrivateImageObjects.ownerProfileId, record.claim.ownerProfileId),
          eq(workshopPrivateImageObjects.packageRecordId, record.claim.packageRecordId),
          eq(workshopPrivateImageObjects.environment, record.claim.environment),
        ))
        .for('update');
      if (!object || object.state !== 'planned' || object.quotaReleasedAt !== null) {
        return failure('PRIVATE_IMAGE_NOT_AVAILABLE');
      }
      const planned = mapPrivateObject(object);
      if (!sameObjectPlan(planned, {
        claim: record.claim,
        pathname: record.pathname,
        metadata: record.metadata,
        plannedAt: record.completedAt,
      })) {
        return failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      if (usage.privateBlobReservedBytes < intent.reservedBytes) {
        return failure('PRIVATE_BLOB_QUOTA_EXCEEDED');
      }
      const releasedNormalizationHeadroom = WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES;
      if (intent.reservedBytes < releasedNormalizationHeadroom) {
        return failure('PRIVATE_BLOB_QUOTA_EXCEEDED');
      }
      const nextReserved = usage.privateBlobReservedBytes
        - releasedNormalizationHeadroom;
      const nextPrivate = usage.unpublishedPrivateBlobBytes + object.byteLength;
      if (nextPrivate + nextReserved > WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES) {
        return failure('PRIVATE_BLOB_QUOTA_EXCEEDED');
      }
      const [activated] = await transaction.update(workshopPrivateImageObjects).set({
        state: 'active',
        blobUrl: record.blobUrl,
        etag: record.etag,
        unreferencedAt: record.completedAt,
        updatedAt: record.completedAt,
      }).where(and(
        eq(workshopPrivateImageObjects.privateObjectId, object.privateObjectId),
        eq(workshopPrivateImageObjects.state, 'planned'),
        eq(workshopPrivateImageObjects.sourceUploadIntentId, intent.uploadIntentId),
        eq(workshopPrivateImageObjects.packageRecordId, record.claim.packageRecordId),
      )).returning();
      if (!activated) return failure('UPLOAD_INTENT_STATE_CONFLICT');
      await transaction.update(workshopProfileUsage).set({
        privateBlobReservedBytes: nextReserved,
        unpublishedPrivateBlobBytes: nextPrivate,
        updatedAt: record.completedAt,
      }).where(eq(workshopProfileUsage.profileId, intent.ownerProfileId));
      const [ready] = await transaction.update(workshopImageUploadIntents).set({
        state: 'ready',
        reservedBytes: intent.reservedBytes - releasedNormalizationHeadroom,
        leaseId: null,
        leaseAcquiredAt: null,
        leaseExpiresAt: null,
        readyAt: record.completedAt,
        cleanupNextAttemptAt: new Date(Math.max(
          record.completedAt.getTime(),
          intent.uploadTokenExpiresAt.getTime() + WORKSHOP_ABANDONING_IMAGE_QUIESCENCE_MS,
        )),
        updatedAt: record.completedAt,
      }).where(and(
        eq(workshopImageUploadIntents.uploadIntentId, intent.uploadIntentId),
        eq(workshopImageUploadIntents.state, 'processing'),
        eq(workshopImageUploadIntents.leaseId, record.claim.leaseId),
      )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
      if (!ready) {
        throw new Error('Workshop normalization finalization lost its intent lock');
      }
      const [releasedPermit] = await transaction.delete(
        workshopImageNormalizationPermits,
      ).where(and(
        eq(workshopImageNormalizationPermits.permitId, record.claim.leaseId),
        eq(
          workshopImageNormalizationPermits.uploadIntentId,
          record.claim.uploadIntentId,
        ),
      )).returning({ permitId: workshopImageNormalizationPermits.permitId });
      if (!releasedPermit) {
        throw new Error('Workshop normalization finalization lost its permit');
      }
      const gcHandoff = await scheduleAssetGcCleanup(transaction, {
        outboxId: record.gcOutboxId,
        privateObjectId: activated.privateObjectId,
        availableAt: new Date(
          record.completedAt.getTime() + WORKSHOP_PRIVATE_IMAGE_ORPHAN_GRACE_MS,
        ),
      });
      return success(Object.freeze({
        metadata: mapPrivateObject(activated).metadata,
        gcOutboxId: gcHandoff.created ? gcHandoff.outboxId : null,
      }));
    },

    async failNormalization(transaction, record) {
      if (!await lockClaimLineage(transaction, record.claim)) {
        return failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      const intent = await lockClaimIntent(
        transaction,
        record.claim,
        true,
        record.failedAt,
      );
      if (!intent) return failure('UPLOAD_INTENT_STATE_CONFLICT');
      if (!await lockNormalizationPermit(transaction, record.claim, record.failedAt)) {
        return failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      const [failed] = await transaction.update(workshopImageUploadIntents).set({
        state: 'failed',
        failureCode: record.failureCode,
        failedAt: record.failedAt,
        leaseId: null,
        leaseAcquiredAt: null,
        leaseExpiresAt: null,
        cleanupNextAttemptAt: new Date(Math.max(
          record.failedAt.getTime(),
          intent.uploadTokenExpiresAt.getTime() + WORKSHOP_ABANDONING_IMAGE_QUIESCENCE_MS,
        )),
        updatedAt: record.failedAt,
      }).where(and(
        eq(workshopImageUploadIntents.uploadIntentId, intent.uploadIntentId),
        eq(workshopImageUploadIntents.state, 'processing'),
        eq(workshopImageUploadIntents.leaseId, record.claim.leaseId),
      )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
      if (!failed) {
        throw new Error('Workshop normalization failure lost its intent lock');
      }
      const [releasedPermit] = await transaction.delete(
        workshopImageNormalizationPermits,
      ).where(and(
        eq(workshopImageNormalizationPermits.permitId, record.claim.leaseId),
        eq(
          workshopImageNormalizationPermits.uploadIntentId,
          record.claim.uploadIntentId,
        ),
      )).returning({ permitId: workshopImageNormalizationPermits.permitId });
      if (!releasedPermit) {
        throw new Error('Workshop normalization failure lost its permit');
      }
      const [plannedObject] = await transaction
        .select({ privateObjectId: workshopPrivateImageObjects.privateObjectId })
        .from(workshopPrivateImageObjects)
        .where(and(
          eq(workshopPrivateImageObjects.privateObjectId, record.claim.privateObjectId),
          eq(workshopPrivateImageObjects.state, 'planned'),
          eq(workshopPrivateImageObjects.referenceCount, 0),
        ))
        .for('update');
      let gcOutboxId: string | null = null;
      if (plannedObject) {
        const deleteNextAttemptAt = new Date(
          record.failedAt.getTime() + WORKSHOP_ABANDONING_IMAGE_QUIESCENCE_MS,
        );
        const [abandoning] = await transaction.update(workshopPrivateImageObjects).set({
          state: 'abandoning',
          pendingDeleteAt: record.failedAt,
          deleteNextAttemptAt,
          updatedAt: record.failedAt,
        }).where(and(
          eq(workshopPrivateImageObjects.privateObjectId, plannedObject.privateObjectId),
          eq(workshopPrivateImageObjects.state, 'planned'),
        )).returning({ privateObjectId: workshopPrivateImageObjects.privateObjectId });
        if (!abandoning) {
          throw new Error('Workshop normalization failure lost its planned object');
        }
        const gcHandoff = await scheduleAssetGcCleanup(transaction, {
          outboxId: record.gcOutboxId,
          privateObjectId: abandoning.privateObjectId,
          availableAt: deleteNextAttemptAt,
        });
        gcOutboxId = gcHandoff.created ? gcHandoff.outboxId : null;
      }
      return success(Object.freeze({ gcOutboxId }));
    },

    async attachImage(transaction, record) {
      const replay = await readAttachmentReplay(transaction, record);
      if (replay) return replay;

      const assetRecordId = record.operation.assetId.slice('asset_'.length);
      let gcOutboxId: string | null = null;
      /*
       * Discover the existing owner without a lock so the shared Draft primitive can acquire every
       * quota ledger in the global package -> usage order. The locked re-read below is authoritative;
       * any intervening reference change aborts instead of acquiring a late owner lock.
       */
      const [preliminaryOldReference] = await transaction
        .select({
          privateObjectId: workshopDraftPrivateImageReferences.privateObjectId,
          ownerProfileId: workshopPrivateImageObjects.ownerProfileId,
        })
        .from(workshopDraftPrivateImageReferences)
        .innerJoin(
          workshopPrivateImageObjects,
          eq(
            workshopPrivateImageObjects.privateObjectId,
            workshopDraftPrivateImageReferences.privateObjectId,
          ),
        )
        .where(and(
          eq(workshopDraftPrivateImageReferences.draftId, record.draftId),
          eq(workshopDraftPrivateImageReferences.assetId, assetRecordId),
        ))
        .limit(1);
      const requiredPrivateUsageProfileIds = [
        record.actor.profileId,
        ...(preliminaryOldReference ? [preliminaryOldReference.ownerProfileId] : []),
      ];
      const mutation = await draftUpdates.apply(transaction, {
        actor: record.actor,
        draftId: record.draftId,
        expectedRevision: record.expectedRevision,
        requiredPrivateUsageProfileIds,
      }, async ({ transaction: readTransaction, lockedDraft }) => {
        const [intent] = await readTransaction
          .select()
          .from(workshopImageUploadIntents)
          .where(and(
            eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
            eq(workshopImageUploadIntents.ownerProfileId, record.actor.profileId),
            eq(workshopImageUploadIntents.packageRecordId, lockedDraft.packageRecordId),
            eq(workshopImageUploadIntents.draftId, record.draftId),
            eq(workshopImageUploadIntents.environment, record.environment),
          ))
          .for('update');
        if (!intent) throw new WorkshopImageError(
          'UPLOAD_INTENT_NOT_FOUND',
          'The requested normalized image upload does not exist',
        );
        if (intent.state !== 'ready') throw new WorkshopImageError(
          'UPLOAD_INTENT_STATE_CONFLICT',
          'The normalized image upload is not ready to attach',
        );
        if (intent.expiresAt <= record.attachedAt) throw new WorkshopImageError(
          'UPLOAD_INTENT_EXPIRED',
          'The normalized image upload has expired before attachment',
        );
        const [object] = await readTransaction
          .select()
          .from(workshopPrivateImageObjects)
          .where(and(
            eq(workshopPrivateImageObjects.privateObjectId, intent.privateObjectId),
            eq(workshopPrivateImageObjects.sourceUploadIntentId, intent.uploadIntentId),
            eq(workshopPrivateImageObjects.ownerProfileId, intent.ownerProfileId),
            eq(workshopPrivateImageObjects.packageRecordId, lockedDraft.packageRecordId),
            eq(workshopPrivateImageObjects.environment, record.environment),
          ))
          .for('update');
        if (!object || object.state !== 'active' || object.quotaReleasedAt !== null) {
          throw new WorkshopImageError(
            'PRIVATE_IMAGE_NOT_AVAILABLE',
            'The normalized private image is not referenceable',
          );
        }

        const currentAsset = lockedDraft.draft.assets[record.operation.assetId];
        if (record.operation.kind === 'replace' && !currentAsset) {
          throw new WorkshopImageError('ASSET_NOT_FOUND', 'The Workshop asset does not exist');
        }
        const createOperation = record.operation.kind === 'create'
          ? record.operation
          : null;
        if (createOperation && Object.values(lockedDraft.draft.assets).some(
          (asset) => asset.path === createOperation.path,
        )) {
          throw new WorkshopImageError(
            'ASSET_PATH_CONFLICT',
            'The Workshop asset path is already in use',
          );
        }
        const targetPath = createOperation?.path ?? currentAsset!.path;
        const purpose = workshopImageUploadPurposeSchema.safeParse(intent.purpose);
        const expectedPurpose = targetPath === WORKSHOP_COVER_ASSET_PATH
          ? 'cover'
          : 'asset';
        if (!purpose.success || purpose.data !== expectedPurpose) {
          throw new WorkshopImageError(
            'UPLOAD_PURPOSE_MISMATCH',
            'The image upload purpose does not match the target asset path',
          );
        }
        const expectedNormalizerVersion = purpose.data === 'cover'
          ? WORKSHOP_COVER_IMAGE_NORMALIZER_VERSION
          : WORKSHOP_ASSET_IMAGE_NORMALIZER_VERSION;
        if (object.normalizerVersion !== expectedNormalizerVersion) {
          throw new WorkshopImageError(
            'UPLOAD_PURPOSE_MISMATCH',
            'The normalized image profile does not match the target asset path',
          );
        }

        const [oldReference] = await readTransaction
          .select({
            privateObjectId: workshopDraftPrivateImageReferences.privateObjectId,
            ownerProfileId: workshopPrivateImageObjects.ownerProfileId,
          })
          .from(workshopDraftPrivateImageReferences)
          .innerJoin(
            workshopPrivateImageObjects,
            eq(
              workshopPrivateImageObjects.privateObjectId,
              workshopDraftPrivateImageReferences.privateObjectId,
            ),
          )
          .where(and(
            eq(workshopDraftPrivateImageReferences.draftId, record.draftId),
            eq(workshopDraftPrivateImageReferences.assetId, assetRecordId),
          ))
          .for('update', { of: workshopDraftPrivateImageReferences });
        if (!hasSameReferenceOwner(preliminaryOldReference, oldReference)) {
          throw new WorkshopImageError(
            'PRIVATE_IMAGE_NOT_AVAILABLE',
            'The private image reference owner changed during attachment',
          );
        }
        if (
          currentAsset?.source.kind === 'draft_private'
          && oldReference?.privateObjectId !== currentAsset.source.privateObjectId
        ) {
          throw new WorkshopImageError(
            'PRIVATE_IMAGE_NOT_AVAILABLE',
            'The Draft private image projection is inconsistent',
          );
        }
        if (currentAsset?.source.kind !== 'draft_private' && oldReference) {
          throw new WorkshopImageError(
            'PRIVATE_IMAGE_NOT_AVAILABLE',
            'The Draft inherited image has an unexpected private reference',
          );
        }

        const referenceOwnerProfileIds = [
          object.ownerProfileId,
          ...(oldReference ? [oldReference.ownerProfileId] : []),
        ];
        const prelockedOwnerProfileIds = new Set(requiredPrivateUsageProfileIds);
        if (referenceOwnerProfileIds.some((profileId) => !prelockedOwnerProfileIds.has(profileId))) {
          throw new WorkshopImageError(
            'PRIVATE_IMAGE_NOT_AVAILABLE',
            'A private image owner changed after quota ledgers were locked',
          );
        }
        if (
          lockedDraft.packageType === 'mod'
          && referenceOwnerProfileIds.some((profileId) => profileId !== record.actor.profileId)
        ) {
          throw new WorkshopImageError(
            'PRIVATE_IMAGE_NOT_AVAILABLE',
            'The MOD private image owner does not match its package owner',
          );
        }
        const proposedDraft = structuredClone(lockedDraft.draft);
        proposedDraft.assets[record.operation.assetId] = {
          label: record.operation.kind === 'create'
            ? record.operation.label
            : currentAsset!.label,
          path: record.operation.kind === 'create'
            ? record.operation.path
            : currentAsset!.path,
          blobId: object.blobId,
          source: {
            kind: 'draft_private',
            privateObjectId: object.privateObjectId,
            blobId: object.blobId,
          },
        };
        return {
          draft: proposedDraft,
          identityDelta: {
            createdEntryIds: [],
            deletedEntryIds: [],
            createdAssetIds: record.operation.kind === 'create'
              ? [record.operation.assetId]
              : [],
            deletedAssetIds: [],
          },
          result: { assetId: record.operation.assetId },
          async afterWrite({ transaction: writeTransaction, savedDraft }) {
            if (oldReference) {
              await writeTransaction.delete(workshopDraftPrivateImageReferences).where(and(
                eq(workshopDraftPrivateImageReferences.draftId, record.draftId),
                eq(workshopDraftPrivateImageReferences.assetId, assetRecordId),
              ));
            }
            await writeTransaction.insert(workshopDraftPrivateImageReferences).values({
              draftId: record.draftId,
              assetId: assetRecordId,
              privateObjectId: object.privateObjectId,
              packageRecordId: lockedDraft.packageRecordId,
              createdAt: record.attachedAt,
            });
            if (oldReference) {
              const [oldObject] = await writeTransaction.select({
                state: workshopPrivateImageObjects.state,
                referenceCount: workshopPrivateImageObjects.referenceCount,
                unreferencedAt: workshopPrivateImageObjects.unreferencedAt,
              }).from(workshopPrivateImageObjects).where(eq(
                workshopPrivateImageObjects.privateObjectId,
                oldReference.privateObjectId,
              )).for('update');
              if (!oldObject) {
                throw new Error('Replaced Workshop private image object is missing');
              }
              if (
                oldObject.state === 'active'
                && oldObject.referenceCount === 0
                && oldObject.unreferencedAt !== null
              ) {
                const gcHandoff = await scheduleAssetGcCleanup(writeTransaction, {
                  outboxId: record.gcOutboxId,
                  privateObjectId: oldReference.privateObjectId,
                  availableAt: new Date(
                    oldObject.unreferencedAt.getTime()
                      + WORKSHOP_PRIVATE_IMAGE_ORPHAN_GRACE_MS,
                  ),
                });
                gcOutboxId = gcHandoff.created ? gcHandoff.outboxId : null;
              }
            }
            const [attached] = await writeTransaction.update(workshopImageUploadIntents).set({
              state: 'attached',
              attachmentFingerprint: record.mutationFingerprint,
              attachedAssetId: record.operation.assetId.slice('asset_'.length),
              attachedDraftRevision: savedDraft.revision,
              attachedAt: record.attachedAt,
              updatedAt: record.attachedAt,
            }).where(and(
              eq(workshopImageUploadIntents.uploadIntentId, intent.uploadIntentId),
              eq(workshopImageUploadIntents.state, 'ready'),
              eq(workshopImageUploadIntents.privateObjectId, object.privateObjectId),
              eq(workshopImageUploadIntents.packageRecordId, lockedDraft.packageRecordId),
              eq(workshopImageUploadIntents.draftId, record.draftId),
            )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
            if (!attached) throw new WorkshopImageError(
              'UPLOAD_INTENT_STATE_CONFLICT',
              'The normalized image was attached concurrently',
            );

          },
        };
      });
      if (!mutation.ok) {
        const committedReplay = await readAttachmentReplay(transaction, record);
        return committedReplay ?? mapAuthoringFailure(mutation.code);
      }
      return success(Object.freeze({
        attachment: Object.freeze({
          draftId: record.draftId,
          assetId: mutation.value.result.assetId,
          revision: mutation.value.savedDraft.revision,
        }),
        gcOutboxId,
      }));
    },

    async getPreviewDescriptor(transaction, record) {
      const [visible] = await transaction
        .select({
          object: workshopPrivateImageObjects,
          packageType: workshopPackages.type,
          ownerProfileId: workshopPackages.ownerProfileId,
        })
        .from(workshopDraftPrivateImageReferences)
        .innerJoin(
          workshopPrivateImageObjects,
          eq(
            workshopPrivateImageObjects.privateObjectId,
            workshopDraftPrivateImageReferences.privateObjectId,
          ),
        )
        .innerJoin(
          workshopAuthoringDrafts,
          eq(
            workshopAuthoringDrafts.draftId,
            workshopDraftPrivateImageReferences.draftId,
          ),
        )
        .innerJoin(
          workshopPackageVersionWorkflows,
          eq(
            workshopPackageVersionWorkflows.workItemId,
            workshopAuthoringDrafts.workItemId,
          ),
        )
        .innerJoin(
          workshopPackages,
          eq(
            workshopPackages.packageRecordId,
            workshopPackageVersionWorkflows.packageRecordId,
          ),
        )
        .where(and(
          eq(workshopPrivateImageObjects.privateObjectId, record.privateObjectId),
          eq(workshopPrivateImageObjects.environment, record.environment),
          eq(workshopPrivateImageObjects.state, 'active'),
          isNull(workshopPrivateImageObjects.quotaReleasedAt),
          isNull(workshopPackages.deletedAt),
        ))
        .limit(1);
      if (
        !visible
        || !hasWorkshopPackageMutationCapability(
          record.actor,
          visible.packageType,
          visible.ownerProfileId,
          'edit_owned_mod',
        )
      ) {
        return failure('PRIVATE_IMAGE_NOT_FOUND');
      }
      if (visible.object.etag === null) return failure('PRIVATE_IMAGE_NOT_AVAILABLE');
      return success(Object.freeze({
        privateObjectId: visible.object.privateObjectId,
        pathname: asServerOwnedPathname(visible.object.pathname),
        blobId: visible.object.blobId,
        sha256: visible.object.sha256,
        mimeType: 'image/webp' as const,
        width: visible.object.width,
        height: visible.object.height,
        byteLength: visible.object.byteLength,
        etag: visible.object.etag,
      } satisfies PrivateImagePreviewDescriptor));
    },

    async getDraftAssetPreviewDescriptor(transaction, record) {
      const [draftRow] = await transaction.select({
        draftId: workshopAuthoringDrafts.draftId,
        workItemId: workshopAuthoringDrafts.workItemId,
        revision: workshopAuthoringDrafts.revision,
        frozenAt: workshopAuthoringDrafts.frozenAt,
        packageRecordId: workshopPackages.packageRecordId,
        packageType: workshopPackages.type,
        ownerProfileId: workshopPackages.ownerProfileId,
        contentEnvelope: workshopAuthoringDrafts.contentEnvelope,
        contentHash: workshopAuthoringDrafts.contentHash,
        payloadBytes: workshopAuthoringDrafts.payloadBytes,
        baseContentHash: workshopAuthoringDrafts.baseContentHash,
        basePayloadBytes: workshopAuthoringDrafts.basePayloadBytes,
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
      ).where(and(
        eq(workshopAuthoringDrafts.draftId, record.draftId),
        isNull(workshopPackages.deletedAt),
      )).limit(1);
      if (
        !draftRow
        || !hasWorkshopPackageMutationCapability(
          record.actor,
          draftRow.packageType,
          draftRow.ownerProfileId,
          'edit_owned_mod',
        )
      ) {
        return failure('ASSET_NOT_FOUND');
      }

      const draft = (await readMaterializedAuthoringDraft(transaction, draftRow)).data;
      const draftAsset = draft.assets[record.assetId];
      const assetRecordId = record.assetId.slice('asset_'.length);

      if (draftRow.frozenAt !== null) {
        // Promotion replaces mutable Draft references with immutable Submission references.
        const [submittedAsset] = await transaction.select({
          referenceBlobId: workshopSubmissionPrivateImageReferences.blobId,
          object: workshopPrivateImageObjects,
        }).from(workshopSubmissions).innerJoin(
          workshopSubmissionPrivateImageReferences,
          eq(
            workshopSubmissionPrivateImageReferences.submissionId,
            workshopSubmissions.submissionId,
          ),
        ).innerJoin(
          workshopPrivateImageObjects,
          and(
            eq(
              workshopPrivateImageObjects.privateObjectId,
              workshopSubmissionPrivateImageReferences.privateObjectId,
            ),
            eq(
              workshopPrivateImageObjects.blobId,
              workshopSubmissionPrivateImageReferences.blobId,
            ),
          ),
        ).where(and(
          eq(workshopSubmissions.workItemId, draftRow.workItemId),
          eq(workshopSubmissions.packageRecordId, draftRow.packageRecordId),
          eq(workshopSubmissionPrivateImageReferences.assetId, assetRecordId),
          eq(workshopPrivateImageObjects.packageRecordId, draftRow.packageRecordId),
          eq(workshopPrivateImageObjects.environment, record.environment),
          eq(workshopPrivateImageObjects.state, 'active'),
        )).limit(1);
        const descriptor = submittedAsset
          ? projectPrivateAssetPreview(submittedAsset.object)
          : null;
        if (
          descriptor
          && descriptor.blobId === submittedAsset?.referenceBlobId
        ) {
          return success(descriptor);
        }
      }

      if (!draftAsset) return failure('ASSET_NOT_FOUND');

      if (draftAsset.source.kind === 'draft_private') {
        const [visible] = await transaction.select({
          privateObjectId: workshopDraftPrivateImageReferences.privateObjectId,
          packageRecordId: workshopDraftPrivateImageReferences.packageRecordId,
          object: workshopPrivateImageObjects,
        }).from(workshopDraftPrivateImageReferences).innerJoin(
          workshopPrivateImageObjects,
          eq(
            workshopPrivateImageObjects.privateObjectId,
            workshopDraftPrivateImageReferences.privateObjectId,
          ),
        ).where(and(
          eq(workshopDraftPrivateImageReferences.draftId, record.draftId),
          eq(workshopDraftPrivateImageReferences.assetId, assetRecordId),
          eq(
            workshopDraftPrivateImageReferences.packageRecordId,
            draftRow.packageRecordId,
          ),
          eq(
            workshopDraftPrivateImageReferences.privateObjectId,
            draftAsset.source.privateObjectId,
          ),
          eq(workshopPrivateImageObjects.environment, record.environment),
          eq(workshopPrivateImageObjects.state, 'active'),
          isNull(workshopPrivateImageObjects.quotaReleasedAt),
        )).limit(1);
        if (!visible || visible.object.blobId !== draftAsset.blobId) {
          return failure('ASSET_NOT_FOUND');
        }
        const descriptor = projectPrivateAssetPreview(visible.object);
        return descriptor ? success(descriptor) : failure('ASSET_NOT_FOUND');
      }

      const [releaseAsset] = await transaction.select({
        pathname: workshopPackageReleaseAssetLineage.pathname,
        blobId: workshopPackageReleaseAssetLineage.blobId,
        sha256: workshopPackageReleaseAssetLineage.sha256,
        mimeType: workshopPackageReleaseAssetLineage.mimeType,
        width: workshopPackageReleaseAssetLineage.width,
        height: workshopPackageReleaseAssetLineage.height,
        byteLength: workshopPackageReleaseAssetLineage.byteLength,
        etag: workshopPackageReleaseAssetLineage.etag,
      }).from(workshopPackageReleaseAssetLineage).where(and(
        eq(workshopPackageReleaseAssetLineage.releaseId, draftAsset.source.releaseId),
        eq(workshopPackageReleaseAssetLineage.packageRecordId, draftRow.packageRecordId),
        eq(workshopPackageReleaseAssetLineage.assetId, assetRecordId),
      )).limit(1);
      if (
        !releaseAsset
        || releaseAsset.blobId !== draftAsset.blobId
        || releaseAsset.mimeType !== 'image/webp'
      ) {
        return failure('ASSET_NOT_FOUND');
      }
      return success(Object.freeze({
        store: 'public' as const,
        pathname: asServerOwnedPathname(releaseAsset.pathname),
        blobId: releaseAsset.blobId,
        sha256: releaseAsset.sha256,
        mimeType: 'image/webp' as const,
        width: releaseAsset.width,
        height: releaseAsset.height,
        byteLength: releaseAsset.byteLength,
        etag: releaseAsset.etag,
      } satisfies DraftAssetPreviewDescriptor));
    },

    async claimExpiredUpload(transaction, record) {
      const [preliminaryIntent] = await transaction
        .select()
        .from(workshopImageUploadIntents)
        .where(and(
          eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
          eq(workshopImageUploadIntents.environment, record.environment),
        ));
      if (!preliminaryIntent) return Object.freeze({ status: 'terminal' as const });

      const ledgers = await lockMaintenanceLedgers(
        transaction,
        preliminaryIntent.packageRecordId === null ? [] : [preliminaryIntent.packageRecordId],
        [preliminaryIntent.ownerProfileId],
      );
      const [intent] = await transaction
        .select()
        .from(workshopImageUploadIntents)
        .where(and(
          eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
          eq(workshopImageUploadIntents.environment, record.environment),
        ))
        .for('update');
      if (!intent) return Object.freeze({ status: 'terminal' as const });
      const eligibility = classifyExpiredUpload(intent, record);
      if (eligibility.status !== 'due') return eligibility;

      const [object] = await transaction
        .select()
        .from(workshopPrivateImageObjects)
        .where(eq(workshopPrivateImageObjects.privateObjectId, intent.privateObjectId))
        .for('update');
      const shouldExpire = intent.expiresAt <= record.now
        && ['reserved', 'uploaded', 'processing', 'ready'].includes(intent.state);
      let effectiveIntentState = intent.state;
      if (shouldExpire) {
        const [expired] = await transaction.update(workshopImageUploadIntents).set({
          state: 'expired',
          expiredAt: record.now,
          leaseId: null,
          leaseAcquiredAt: null,
          leaseExpiresAt: null,
          cleanupNextAttemptAt: intent.rawReconciledAt === null ? record.now : null,
          updatedAt: record.now,
        }).where(and(
          eq(workshopImageUploadIntents.uploadIntentId, intent.uploadIntentId),
          eq(workshopImageUploadIntents.state, intent.state),
        )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
        if (!expired) throw new Error('Workshop upload expiry lost its intent lock');
        await transaction.delete(workshopImageNormalizationPermits).where(
          eq(workshopImageNormalizationPermits.uploadIntentId, intent.uploadIntentId),
        );
        effectiveIntentState = 'expired';
      }

      if (
        shouldExpire
        && object?.state === 'active'
        && object.referenceCount === 0
        && object.quotaReleasedAt === null
      ) {
        const usage = ledgers.get(object.ownerProfileId);
        if (!usage || usage.unpublishedPrivateBlobBytes < object.byteLength) {
          throw new Error('Workshop private image usage ledger is inconsistent');
        }
        const nextPrivateBlobBytes = usage.unpublishedPrivateBlobBytes - object.byteLength;
        await transaction.update(workshopProfileUsage).set({
          unpublishedPrivateBlobBytes: nextPrivateBlobBytes,
          updatedAt: record.now,
        }).where(eq(workshopProfileUsage.profileId, object.ownerProfileId));
        updateLockedUsage(ledgers, object.ownerProfileId, {
          unpublishedPrivateBlobBytes: nextPrivateBlobBytes,
          privateBlobReservedBytes: usage.privateBlobReservedBytes,
        });
        await transaction.update(workshopPrivateImageObjects).set({
          quotaReleasedAt: record.now,
          updatedAt: record.now,
        }).where(eq(workshopPrivateImageObjects.privateObjectId, object.privateObjectId));
      }

      let cleanupState = object?.state;
      let gcOutboxId: string | null = null;
      if (
        object?.state === 'planned'
        && (effectiveIntentState === 'failed' || effectiveIntentState === 'expired')
      ) {
        const deleteNextAttemptAt = new Date(
          record.now.getTime() + WORKSHOP_ABANDONING_IMAGE_QUIESCENCE_MS,
        );
        const [abandoning] = await transaction.update(workshopPrivateImageObjects).set({
          state: 'abandoning',
          pendingDeleteAt: record.now,
          deleteNextAttemptAt,
          updatedAt: record.now,
        }).where(and(
          eq(workshopPrivateImageObjects.privateObjectId, object.privateObjectId),
          eq(workshopPrivateImageObjects.state, 'planned'),
          eq(workshopPrivateImageObjects.referenceCount, 0),
        )).returning({ privateObjectId: workshopPrivateImageObjects.privateObjectId });
        if (!abandoning) throw new Error('Workshop upload expiry lost its planned object');
        const gcHandoff = await scheduleAssetGcCleanup(transaction, {
          outboxId: record.gcOutboxId,
          privateObjectId: abandoning.privateObjectId,
          availableAt: deleteNextAttemptAt,
        });
        gcOutboxId = gcHandoff.created ? gcHandoff.outboxId : null;
        cleanupState = 'abandoning';
      }

      if (intent.rawReconciledAt !== null) {
        return Object.freeze({ status: 'completed' as const, gcOutboxId });
      }

      const cleanupAttemptCount = intent.cleanupAttemptCount + 1;
      const [claimed] = await transaction.update(workshopImageUploadIntents).set({
        cleanupLeaseId: record.cleanupLeaseId,
        cleanupLeaseAcquiredAt: record.now,
        cleanupLeaseExpiresAt: record.cleanupLeaseExpiresAt,
        cleanupAttemptCount,
        cleanupFailureCode: null,
        updatedAt: record.now,
      }).where(and(
        eq(workshopImageUploadIntents.uploadIntentId, intent.uploadIntentId),
        inArray(workshopImageUploadIntents.state, [
          'ready',
          'attached',
          'failed',
          'expired',
        ]),
        isNull(workshopImageUploadIntents.rawReconciledAt),
        lte(workshopImageUploadIntents.cleanupNextAttemptAt, record.now),
        or(
          isNull(workshopImageUploadIntents.cleanupLeaseExpiresAt),
          lte(workshopImageUploadIntents.cleanupLeaseExpiresAt, record.now),
        ),
      )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
      if (!claimed) throw new Error('Workshop upload expiry could not claim the due intent');

      const cleanup: ExpiredUploadCleanup = Object.freeze({
        uploadIntentId: intent.uploadIntentId,
        cleanupLeaseId: record.cleanupLeaseId,
        cleanupAttemptCount,
        ownerProfileId: intent.ownerProfileId,
        quarantinePathname: asServerOwnedPathname(intent.quarantinePathname),
        privateObject: object
          ? Object.freeze({
              privateObjectId: object.privateObjectId,
              state: cleanupState ?? object.state,
              pathname: asServerOwnedPathname(object.pathname),
            })
          : null,
      });
      return Object.freeze({ status: 'claimed' as const, cleanup, gcOutboxId });
    },

    async completeExpiredUpload(transaction, record) {
      const [preliminaryIntent] = await transaction
        .select()
        .from(workshopImageUploadIntents)
        .where(and(
          eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
          inArray(workshopImageUploadIntents.state, [
            'ready',
            'attached',
            'failed',
            'expired',
          ]),
          isNull(workshopImageUploadIntents.rawReconciledAt),
          eq(workshopImageUploadIntents.cleanupLeaseId, record.cleanupLeaseId),
          gte(workshopImageUploadIntents.cleanupLeaseExpiresAt, record.completedAt),
        ));
      if (!preliminaryIntent) return null;
      const ledgers = await lockMaintenanceLedgers(
        transaction,
        preliminaryIntent.packageRecordId === null ? [] : [preliminaryIntent.packageRecordId],
        [preliminaryIntent.ownerProfileId],
      );
      const [intent] = await transaction
        .select()
        .from(workshopImageUploadIntents)
        .where(and(
          eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
          inArray(workshopImageUploadIntents.state, [
            'ready',
            'attached',
            'failed',
            'expired',
          ]),
          isNull(workshopImageUploadIntents.rawReconciledAt),
          eq(workshopImageUploadIntents.cleanupLeaseId, record.cleanupLeaseId),
          gte(workshopImageUploadIntents.cleanupLeaseExpiresAt, record.completedAt),
        ))
        .for('update');
      if (!intent) return null;
      const [object] = await transaction
        .select()
        .from(workshopPrivateImageObjects)
        .where(eq(workshopPrivateImageObjects.privateObjectId, intent.privateObjectId))
        .for('update');
      const mustRetainReservation = object?.state === 'planned'
        || object?.state === 'abandoning';
      const usage = ledgers.get(intent.ownerProfileId);
      if (!usage) return null;
      if (record.completedAt < intent.rawReconcileUntilAt) {
        const nextAttemptAt = new Date(Math.min(
          record.nextAttemptAt.getTime(),
          intent.rawReconcileUntilAt.getTime(),
        ));
        const [swept] = await transaction.update(workshopImageUploadIntents).set({
          cleanupLeaseId: null,
          cleanupLeaseAcquiredAt: null,
          cleanupLeaseExpiresAt: null,
          cleanupFailureCode: null,
          cleanupNextAttemptAt: nextAttemptAt,
          updatedAt: record.completedAt,
        }).where(and(
          eq(workshopImageUploadIntents.uploadIntentId, intent.uploadIntentId),
          eq(workshopImageUploadIntents.cleanupLeaseId, record.cleanupLeaseId),
          gte(workshopImageUploadIntents.cleanupLeaseExpiresAt, record.completedAt),
          isNull(workshopImageUploadIntents.rawReconciledAt),
        )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
        return swept
          ? Object.freeze({ status: 'retryable' as const, retryAt: nextAttemptAt })
          : null;
      }

      const nextIntentReservedBytes = mustRetainReservation
        ? WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES
        : 0;
      if (intent.reservedBytes < nextIntentReservedBytes) return null;
      const releasedReservationBytes = intent.reservedBytes - nextIntentReservedBytes;
      if (usage.privateBlobReservedBytes < releasedReservationBytes) return null;
      if (releasedReservationBytes > 0) {
        const nextReservedBytes = usage.privateBlobReservedBytes - releasedReservationBytes;
        await transaction.update(workshopProfileUsage).set({
          privateBlobReservedBytes: nextReservedBytes,
          updatedAt: record.completedAt,
        }).where(eq(workshopProfileUsage.profileId, intent.ownerProfileId));
        updateLockedUsage(ledgers, intent.ownerProfileId, {
          unpublishedPrivateBlobBytes: usage.unpublishedPrivateBlobBytes,
          privateBlobReservedBytes: nextReservedBytes,
        });
      }
      const [completed] = await transaction.update(workshopImageUploadIntents).set({
        rawDeletedAt: record.completedAt,
        rawReconciledAt: record.completedAt,
        reservedBytes: nextIntentReservedBytes,
        quotaReleasedAt: nextIntentReservedBytes === 0 ? record.completedAt : null,
        cleanupLeaseId: null,
        cleanupLeaseAcquiredAt: null,
        cleanupLeaseExpiresAt: null,
        cleanupFailureCode: null,
        cleanupNextAttemptAt: null,
        updatedAt: record.completedAt,
      }).where(and(
        eq(workshopImageUploadIntents.uploadIntentId, intent.uploadIntentId),
        eq(workshopImageUploadIntents.cleanupLeaseId, record.cleanupLeaseId),
        gte(workshopImageUploadIntents.cleanupLeaseExpiresAt, record.completedAt),
        isNull(workshopImageUploadIntents.rawReconciledAt),
      )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
      return completed ? Object.freeze({ status: 'completed' as const }) : null;
    },

    async failExpiredUpload(transaction, record) {
      const [failed] = await transaction.update(workshopImageUploadIntents).set({
        cleanupLeaseId: null,
        cleanupLeaseAcquiredAt: null,
        cleanupLeaseExpiresAt: null,
        cleanupFailureCode: record.failureCode,
        cleanupNextAttemptAt: record.nextAttemptAt,
        updatedAt: record.failedAt,
      }).where(and(
        eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
        inArray(workshopImageUploadIntents.state, [
          'ready',
          'attached',
          'failed',
          'expired',
        ]),
        isNull(workshopImageUploadIntents.rawReconciledAt),
        eq(workshopImageUploadIntents.cleanupLeaseId, record.cleanupLeaseId),
        gte(workshopImageUploadIntents.cleanupLeaseExpiresAt, record.failedAt),
      )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
      return failed
        ? Object.freeze({ status: 'retryable' as const, retryAt: record.nextAttemptAt })
        : null;
    },

    async claimPrivateImageGc(transaction, record) {
      const [preliminaryObject] = await transaction
        .select()
        .from(workshopPrivateImageObjects)
        .where(and(
          eq(workshopPrivateImageObjects.privateObjectId, record.privateObjectId),
          eq(workshopPrivateImageObjects.environment, record.environment),
        ));
      if (!preliminaryObject) return Object.freeze({ status: 'terminal' as const });
      await lockMaintenanceLedgers(
        transaction,
        preliminaryObject.packageRecordId === null ? [] : [preliminaryObject.packageRecordId],
        [],
      );
      const [object] = await transaction
        .select()
        .from(workshopPrivateImageObjects)
        .where(and(
          eq(workshopPrivateImageObjects.privateObjectId, record.privateObjectId),
          eq(workshopPrivateImageObjects.environment, record.environment),
        ))
        .for('update');
      if (!object) return Object.freeze({ status: 'terminal' as const });
      const eligibility = classifyPrivateImageGc(object, record);
      if (eligibility.status === 'awaiting_quota') {
        const [intent] = await transaction.select().from(workshopImageUploadIntents).where(and(
          eq(workshopImageUploadIntents.uploadIntentId, object.sourceUploadIntentId),
          eq(workshopImageUploadIntents.environment, record.environment),
        ));
        if (!intent) throw new Error('Workshop private image source intent is missing');
        const retryAt = intent.cleanupLeaseExpiresAt !== null
          && intent.cleanupLeaseExpiresAt > record.now
          ? intent.cleanupLeaseExpiresAt
          : uploadCleanupDueAt(intent) ?? intent.expiresAt;
        return Object.freeze({ status: 'not_due' as const, retryAt });
      }
      if (eligibility.status !== 'due') return eligibility;

      let claimedState: PrivateImageGcClaim['state'];
      if (object.state === 'active') {
        claimedState = 'pending_delete';
      } else if (
        object.state === 'pending_delete'
        || object.state === 'abandoning'
        || object.state === 'abandoned'
      ) {
        claimedState = object.state;
      } else {
        return Object.freeze({ status: 'terminal' as const });
      }
      const pendingDeleteAt = object.pendingDeleteAt ?? record.now;
      const deleteAttemptCount = object.deleteAttemptCount + 1;
      const [claimed] = await transaction.update(workshopPrivateImageObjects).set({
        state: claimedState,
        pendingDeleteAt,
        deleteNextAttemptAt: object.deleteNextAttemptAt ?? record.now,
        deleteLeaseId: record.leaseId,
        deleteLeaseAcquiredAt: record.now,
        deleteLeaseExpiresAt: record.leaseExpiresAt,
        deleteAttemptCount,
        deleteFailureCode: null,
        updatedAt: record.now,
      }).where(and(
        eq(workshopPrivateImageObjects.privateObjectId, object.privateObjectId),
        eq(workshopPrivateImageObjects.state, object.state),
        eq(workshopPrivateImageObjects.referenceCount, 0),
      )).returning({ privateObjectId: workshopPrivateImageObjects.privateObjectId });
      if (!claimed) throw new Error('Workshop private image GC could not claim the due object');
      const cleanup: PrivateImageGcClaim = Object.freeze({
        privateObjectId: object.privateObjectId,
        leaseId: record.leaseId,
        pathname: asServerOwnedPathname(object.pathname),
        state: claimedState,
        deleteAttemptCount,
        pendingDeleteAt,
        reconcileUntilAt: object.reconcileUntilAt,
      });
      return Object.freeze({ status: 'claimed' as const, cleanup });
    },

    async completePrivateImageGc(transaction, record) {
      const [preliminaryObject] = await transaction
        .select({
          packageRecordId: workshopPrivateImageObjects.packageRecordId,
          ownerProfileId: workshopPrivateImageObjects.ownerProfileId,
          sourceUploadIntentId: workshopPrivateImageObjects.sourceUploadIntentId,
          state: workshopPrivateImageObjects.state,
        })
        .from(workshopPrivateImageObjects)
        .where(eq(workshopPrivateImageObjects.privateObjectId, record.privateObjectId));
      if (!preliminaryObject) return null;
      const ledgers = await lockMaintenanceLedgers(
        transaction,
        preliminaryObject.packageRecordId === null ? [] : [preliminaryObject.packageRecordId],
        preliminaryObject.state === 'abandoning' ? [preliminaryObject.ownerProfileId] : [],
      );
      const [intent] = preliminaryObject.state === 'abandoning'
        ? await transaction
            .select()
            .from(workshopImageUploadIntents)
            .where(eq(
              workshopImageUploadIntents.uploadIntentId,
              preliminaryObject.sourceUploadIntentId,
            ))
            .for('update')
        : [undefined];
      const [object] = await transaction
        .select()
        .from(workshopPrivateImageObjects)
        .where(and(
          eq(workshopPrivateImageObjects.privateObjectId, record.privateObjectId),
          inArray(workshopPrivateImageObjects.state, [
            'pending_delete',
            'abandoning',
            'abandoned',
          ]),
          eq(workshopPrivateImageObjects.referenceCount, 0),
          eq(workshopPrivateImageObjects.deleteLeaseId, record.leaseId),
          or(
            inArray(workshopPrivateImageObjects.state, ['pending_delete', 'abandoning']),
            isNull(workshopPrivateImageObjects.reconciledAt),
          ),
        ))
        .for('update');
      if (!object || object.pendingDeleteAt === null) return null;
      const nextIntentReservedBytes = intent?.rawReconciledAt === null
        ? intent.declaredByteLength
        : 0;
      const releasedReservationBytes = object.state === 'abandoning' && intent !== undefined
        ? intent.reservedBytes - nextIntentReservedBytes
        : 0;
      const releaseReservation = releasedReservationBytes > 0;
      const usage = releaseReservation && intent
        ? ledgers.get(intent.ownerProfileId)
        : undefined;
      if (
        releaseReservation
        && (!usage || usage.privateBlobReservedBytes < releasedReservationBytes)
      ) return null;
      const reconcilesLateWrites = object.state === 'abandoning'
        || object.state === 'abandoned';
      const reconcileUntilAt = reconcilesLateWrites
        ? object.reconcileUntilAt ?? new Date(
          object.pendingDeleteAt.getTime() + WORKSHOP_LATE_WRITE_RECONCILIATION_MS,
        )
        : null;
      const reconciliationComplete = reconcilesLateWrites
        && reconcileUntilAt !== null
        && record.completedAt >= reconcileUntilAt;
      const nextAttemptAt = reconcileUntilAt !== null && !reconciliationComplete
        ? new Date(Math.min(record.nextAttemptAt.getTime(), reconcileUntilAt.getTime()))
        : null;
      const [completed] = await transaction.update(workshopPrivateImageObjects).set({
        state: reconcilesLateWrites ? 'abandoned' : 'deleted',
        deletedAt: object.deletedAt ?? record.completedAt,
        deleteLeaseId: null,
        deleteLeaseAcquiredAt: null,
        deleteLeaseExpiresAt: null,
        deleteFailureCode: null,
        deleteNextAttemptAt: nextAttemptAt,
        reconcileUntilAt,
        reconciledAt: reconciliationComplete ? record.completedAt : null,
        updatedAt: record.completedAt,
      }).where(and(
        eq(workshopPrivateImageObjects.privateObjectId, record.privateObjectId),
        eq(workshopPrivateImageObjects.state, object.state),
        eq(workshopPrivateImageObjects.referenceCount, 0),
        eq(workshopPrivateImageObjects.deleteLeaseId, record.leaseId),
      )).returning({ privateObjectId: workshopPrivateImageObjects.privateObjectId });
      if (!completed) return null;
      if (releaseReservation && usage && intent) {
        await transaction.update(workshopProfileUsage).set({
          privateBlobReservedBytes:
            usage.privateBlobReservedBytes - releasedReservationBytes,
          updatedAt: record.completedAt,
        }).where(eq(workshopProfileUsage.profileId, intent.ownerProfileId));
        await transaction.update(workshopImageUploadIntents).set({
          reservedBytes: nextIntentReservedBytes,
          quotaReleasedAt: nextIntentReservedBytes === 0 ? record.completedAt : null,
          updatedAt: record.completedAt,
        }).where(and(
          eq(workshopImageUploadIntents.uploadIntentId, intent.uploadIntentId),
          inArray(workshopImageUploadIntents.state, ['expired', 'failed']),
          gt(workshopImageUploadIntents.reservedBytes, nextIntentReservedBytes),
        ));
      }
      return nextAttemptAt === null
        ? Object.freeze({ status: 'completed' as const })
        : Object.freeze({ status: 'retryable' as const, retryAt: nextAttemptAt });
    },

    async failPrivateImageGc(transaction, record) {
      const [preliminaryObject] = await transaction
        .select({ packageRecordId: workshopPrivateImageObjects.packageRecordId })
        .from(workshopPrivateImageObjects)
        .where(eq(workshopPrivateImageObjects.privateObjectId, record.privateObjectId));
      if (!preliminaryObject) return null;
      await lockMaintenanceLedgers(
        transaction,
        preliminaryObject.packageRecordId === null ? [] : [preliminaryObject.packageRecordId],
        [],
      );
      const [object] = await transaction
        .select()
        .from(workshopPrivateImageObjects)
        .where(and(
          eq(workshopPrivateImageObjects.privateObjectId, record.privateObjectId),
          inArray(workshopPrivateImageObjects.state, [
            'pending_delete',
            'abandoning',
            'abandoned',
          ]),
          eq(workshopPrivateImageObjects.referenceCount, 0),
          eq(workshopPrivateImageObjects.deleteLeaseId, record.leaseId),
          or(
            inArray(workshopPrivateImageObjects.state, ['pending_delete', 'abandoning']),
            isNull(workshopPrivateImageObjects.reconciledAt),
          ),
        ))
        .for('update');
      if (!object) return null;
      const reconcileUntilAt = object.state === 'abandoning'
        && object.pendingDeleteAt !== null
        ? new Date(
          object.pendingDeleteAt.getTime() + WORKSHOP_LATE_WRITE_RECONCILIATION_MS,
        )
        : object.reconcileUntilAt;
      const nextAttemptAt = reconcileUntilAt !== null
        ? new Date(Math.min(
          record.nextAttemptAt.getTime(),
          reconcileUntilAt.getTime(),
        ))
        : record.nextAttemptAt;
      const [failed] = await transaction.update(workshopPrivateImageObjects).set({
        deleteLeaseId: null,
        deleteLeaseAcquiredAt: null,
        deleteLeaseExpiresAt: null,
        deleteFailureCode: record.failureCode,
        deleteNextAttemptAt: nextAttemptAt,
        updatedAt: record.failedAt,
      }).where(and(
        eq(workshopPrivateImageObjects.privateObjectId, record.privateObjectId),
        eq(workshopPrivateImageObjects.state, object.state),
        eq(workshopPrivateImageObjects.referenceCount, 0),
        eq(workshopPrivateImageObjects.deleteLeaseId, record.leaseId),
      )).returning({ privateObjectId: workshopPrivateImageObjects.privateObjectId });
      return failed
        ? Object.freeze({ status: 'retryable' as const, retryAt: nextAttemptAt })
        : null;
    },
  } satisfies WorkshopImageAssetPersistence<WorkshopDatabaseTransaction>);
}
