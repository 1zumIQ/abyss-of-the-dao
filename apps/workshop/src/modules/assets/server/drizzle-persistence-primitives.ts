import 'server-only';

import {
  normalizedPrivateImageMetadataSchemaV1,
  WORKSHOP_IMAGE_NORMALIZER_VERSION,
  WORKSHOP_IMAGE_NORMALIZATION_ACCOUNT_CONCURRENCY,
  WORKSHOP_IMAGE_NORMALIZATION_GLOBAL_CONCURRENCY,
  WorkshopImageError,
  type WorkshopImageErrorCode,
} from '@/modules/assets/domain';
import {
  hasWorkshopPackageMutationCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import type { WorkshopDatabaseTransaction } from '@/platform/database/server/client';
import type { ServerOwnedBlobPathname } from '@/platform/blob';
import {
  workshopAuthoringDrafts,
  workshopImageNormalizationPermits,
  workshopImageUploadIntents,
  workshopPackageVersionWorkflows,
  workshopPackages,
  workshopPrivateImageObjects,
  workshopProfileUsage,
} from '@/platform/database/schema';
import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNull,
  lte,
  or,
  sql,
} from 'drizzle-orm';

import type {
  AttachImageRecord,
  BeginImageUploadRecord,
  ClaimExpiredUploadRecord,
  ClaimPrivateImageGcRecord,
  DraftAssetPreviewDescriptor,
  ExpiredUploadClaimResult,
  NormalizeImageClaim,
  PersistedAttachedImage,
  PersistedPrivateImageObject,
  PersistedUploadIntent,
  PlanNormalizedImageRecord,
  PrivateImageGcClaimResult,
  ReadyImageClaim,
  RecordUploadCallbackRecord,
  WorkshopImagePersistenceFailure,
  WorkshopImagePersistenceResult,
} from './persistence';
import {
  WORKSHOP_ABANDONING_IMAGE_QUIESCENCE_MS,
  WORKSHOP_PRIVATE_IMAGE_ORPHAN_GRACE_MS,
} from './retention-policy';

export type PackageType = 'dlc' | 'mod';

export const failure = (code: WorkshopImageErrorCode): WorkshopImagePersistenceFailure => ({
  ok: false,
  code,
});

export function success<Value>(value: Value): WorkshopImagePersistenceResult<Value> {
  return { ok: true, value };
}

export function asServerOwnedPathname(pathname: string): ServerOwnedBlobPathname {
  // Every pathname read here has already passed a database path invariant.
  return pathname as ServerOwnedBlobPathname;
}

export type PrivateAssetPreviewSource = Pick<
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

export function projectPrivateAssetPreview(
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

export type EditableDraftScope = Readonly<{
  packageRecordId: string;
  packageType: PackageType;
  ownerProfileId: string | null;
}>;

export type AfterPackageLock = () => Promise<boolean>;

export async function lockEditableDraftScope(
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

export type UploadIntentRow = typeof workshopImageUploadIntents.$inferSelect;
export type PrivateObjectRow = typeof workshopPrivateImageObjects.$inferSelect;
export type NormalizationPermitRow = typeof workshopImageNormalizationPermits.$inferSelect;

export function mapIntent(row: UploadIntentRow): PersistedUploadIntent | null {
  if (row.packageRecordId === null || row.draftId === null) return null;
  return Object.freeze({
    uploadIntentId: row.uploadIntentId,
    privateObjectId: row.privateObjectId,
    ownerProfileId: row.ownerProfileId,
    packageRecordId: row.packageRecordId,
    draftId: row.draftId,
    environment: row.environment,
    quarantinePathname: asServerOwnedPathname(row.quarantinePathname),
    declaredByteLength: row.declaredByteLength,
    reservedBytes: row.reservedBytes,
    uploadTokenExpiresAt: row.uploadTokenExpiresAt,
    expiresAt: row.expiresAt,
  });
}

export function mapPrivateObject(row: PrivateObjectRow): PersistedPrivateImageObject {
  const metadata = normalizedPrivateImageMetadataSchemaV1.parse({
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

export function exactIntentReplay(
  row: UploadIntentRow,
  record: BeginImageUploadRecord,
  packageRecordId: string,
): boolean {
  return row.ownerProfileId === record.actor.profileId
    && row.clientRequestId === record.clientRequestId
    && row.packageRecordId === packageRecordId
    && row.draftId === record.draftId
    && row.environment === record.environment
    && row.declaredByteLength === record.declaredByteLength
    && row.reservedBytes === record.reservedBytes;
}

export function sameCallbackMetadata(
  row: UploadIntentRow,
  record: RecordUploadCallbackRecord,
): boolean {
  return row.quarantinePathname === record.metadata.pathname
    && row.uploadedByteLength === record.metadata.byteLength
    && row.uploadedContentType === record.metadata.contentType
    && row.uploadedEtag === record.metadata.etag;
}

export function sameObjectPlan(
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

export async function lockClaimLineage(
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

export async function lockClaimIntent(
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

export async function lockNormalizationPermit(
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

export function firstOpenSlot(occupied: ReadonlySet<number>, maximum: number): number | null {
  for (let slot = 1; slot <= maximum; slot += 1) {
    if (!occupied.has(slot)) return slot;
  }
  return null;
}

export async function acquireNormalizationPermit(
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

export async function lockUsage(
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

export type LockedUsageLedger = Readonly<{
  profileId: string;
  unpublishedPrivateBlobBytes: number;
  privateBlobReservedBytes: number;
}>;

export async function lockUsageLedgers(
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
export async function lockMaintenanceLedgers(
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

/** Shared callback transition used by the signed upload callback and self-confirming normalization. */
export async function recordDrizzleWorkshopImageUploadCallback(
  transaction: WorkshopDatabaseTransaction,
  record: RecordUploadCallbackRecord,
): Promise<WorkshopImagePersistenceResult<void>> {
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
      eq(workshopImageUploadIntents.packageRecordId, preliminaryIntent.packageRecordId),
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
    ) return failure('UPLOAD_DECLARED_SIZE_MISMATCH');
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
    ) return success(undefined);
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
}

export function updateLockedUsage(
  ledgers: Map<string, LockedUsageLedger>,
  profileId: string,
  next: Omit<LockedUsageLedger, 'profileId'>,
): void {
  ledgers.set(profileId, Object.freeze({ profileId, ...next }));
}

export function earlierDate(left: Date | null, right: Date | null): Date | null {
  if (left === null) return right;
  if (right === null) return left;
  return left <= right ? left : right;
}

export function laterDate(left: Date, right: Date): Date {
  return left >= right ? left : right;
}

export function uploadCleanupDueAt(intent: UploadIntentRow): Date | null {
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

export function classifyExpiredUpload(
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

export function classifyPrivateImageGc(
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

export function mapReadyClaim(
  intent: UploadIntentRow,
  object: PrivateObjectRow | undefined,
): WorkshopImagePersistenceResult<ReadyImageClaim> {
  if (!object || object.state !== 'active' || object.quotaReleasedAt !== null) {
    return failure('PRIVATE_IMAGE_NOT_AVAILABLE');
  }
  const metadata = mapPrivateObject(object).metadata;
  if (metadata.normalizerVersion !== WORKSHOP_IMAGE_NORMALIZER_VERSION) {
    return failure('UPLOAD_INTENT_STATE_CONFLICT');
  }
  return success(Object.freeze({
    kind: 'ready' as const,
    uploadIntentId: intent.uploadIntentId,
    metadata,
  }));
}

export function mapAuthoringFailure(
  code: string,
): WorkshopImagePersistenceFailure {
  if (code === 'DRAFT_REVISION_CONFLICT') return failure('DRAFT_REVISION_CONFLICT');
  if (code === 'PROFILE_USAGE_NOT_FOUND') return failure('PRIVATE_IMAGE_NOT_AVAILABLE');
  return failure('DRAFT_NOT_EDITABLE');
}

export type PrivateImageReferenceOwner = Readonly<{
  privateObjectId: string;
  ownerProfileId: string;
}>;

export function hasSameReferenceOwner(
  preliminary: PrivateImageReferenceOwner | undefined,
  locked: PrivateImageReferenceOwner | undefined,
): boolean {
  if (!preliminary || !locked) return preliminary === locked;
  return preliminary.privateObjectId === locked.privateObjectId
    && preliminary.ownerProfileId === locked.ownerProfileId;
}

export async function readAttachmentReplay(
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
