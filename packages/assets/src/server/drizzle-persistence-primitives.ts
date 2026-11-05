import 'server-only';

import {
  normalizedPrivateImageMetadataSchemaV1,
  sameNormalizedPrivateImageMetadata,
  WORKSHOP_IMAGE_NORMALIZATION_ACCOUNT_CONCURRENCY,
  WORKSHOP_IMAGE_NORMALIZATION_GLOBAL_CONCURRENCY,
  WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES,
  WorkshopImageError,
  type WorkshopImageErrorCode,
} from '@daoyuan/domain/assets';
import {
  hasWorkshopPackageMutationCapability,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { scheduleAssetExpiryCleanup, scheduleAssetGcCleanup } from '@daoyuan/database/workshop/cleanup-outbox';
import type { ServerOwnedBlobPathname } from '@daoyuan/blob/workshop';
import {
  workshopAuthoringDrafts,
  workshopImageNormalizationPermits,
  workshopImageUploadIntents,
  workshopPackageVersionWorkflows,
  workshopPackages,
  workshopPrivateImageObjects,
  workshopProfileUsage,
} from '@daoyuan/database/workshop/schema';
import {
  and,
  asc,
  eq,
  exists,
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
  ClaimPrivateImageGcRecord,
  DraftAssetPreviewDescriptor,
  ExpireUploadRecord,
  ExpireUploadResult,
  NormalizeImageClaim,
  PersistedAttachedImage,
  PersistedPrivateImageObject,
  PlanNormalizedImageRecord,
  PrivateImageGcClaimResult,
  UploadLeaseClaim,
  WorkshopImagePersistenceFailure,
  WorkshopImagePersistenceResult,
} from './persistence';

type PackageType = 'dlc' | 'mod';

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

export function projectPrivateAssetPreview(
  source: PrivateAssetPreviewSource,
): DraftAssetPreviewDescriptor | null {
  if (
    source.mimeType !== 'image/webp'
    || source.etag === null
    || source.width === null
    || source.height === null
  ) return null;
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

type AfterPackageLock = (scope: EditableDraftScope) => Promise<boolean>;

/** Reads an authorized package scope without taking mutation locks. */
export async function readAuthorizedDraftPackageScope(
  transaction: Pick<WorkshopDatabaseTransaction, 'select'>,
  actor: WorkshopActor,
  draftId: string,
): Promise<EditableDraftScope | null> {
  const [scope] = await transaction
    .select({
      packageRecordId: workshopPackages.packageRecordId,
      packageType: workshopPackages.type,
      ownerProfileId: workshopPackages.ownerProfileId,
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
    .where(and(
      eq(workshopAuthoringDrafts.draftId, draftId),
      isNull(workshopPackages.deletedAt),
    ))
    .limit(1);
  return scope && hasWorkshopPackageMutationCapability(
    actor,
    scope.packageType,
    scope.ownerProfileId,
    'edit_owned_mod',
  ) ? scope : null;
}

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
  if (afterPackageLock && !await afterPackageLock(lockedPackage)) return null;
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
  return lockedPackage;
}

/** Private resources on MODs belong to the package owner; DLC keeps actor ownership. */
export function effectivePrivateResourceOwner(
  actor: WorkshopActor,
  scope: Pick<EditableDraftScope, 'ownerProfileId'>,
): string {
  return scope.ownerProfileId ?? actor.profileId;
}

type UploadIntentRow = typeof workshopImageUploadIntents.$inferSelect;
type PrivateObjectRow = typeof workshopPrivateImageObjects.$inferSelect;
type NormalizationPermitRow = typeof workshopImageNormalizationPermits.$inferSelect;

export function mapPrivateObject(row: PrivateObjectRow): PersistedPrivateImageObject {
  if (row.resourceKind !== 'image') {
    throw new WorkshopImageError(
      'PRIVATE_IMAGE_NOT_AVAILABLE',
      'The private object is not a Workshop image',
    );
  }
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

type UploadIntentReservationRecord = Pick<
  BeginImageUploadRecord,
  | 'actor'
  | 'environment'
  | 'draftId'
  | 'clientRequestId'
  | 'declaredByteLength'
  | 'uploadIntentId'
  | 'privateObjectId'
  | 'reservedBytes'
  | 'createdAt'
  | 'uploadDeadlineAt'
  | 'expiryOutboxId'
> & Readonly<{
  resourceKind: UploadIntentRow['resourceKind'];
  declaredMediaType: string;
}>;

type ReservedUploadIntent = Readonly<{
  packageRecordId: string;
  row: Pick<UploadIntentRow, 'uploadIntentId' | 'privateObjectId' | 'ownerProfileId' | 'uploadDeadlineAt'>;
  /** Present only when this transaction created the first durable expiry handoff. */
  expiryOutboxId: string | null;
}>;

/**
 * Admits one upload intent of any resource kind: locks the editable Draft and
 * its owner's usage, replays an exact pending request, enforces the private
 * quota for the kind's reservation and schedules the intent's expiry.
 */
export async function reserveUploadIntent(
  transaction: WorkshopDatabaseTransaction,
  record: UploadIntentReservationRecord,
): Promise<WorkshopImagePersistenceResult<ReservedUploadIntent>> {
  let usage: Awaited<ReturnType<typeof lockUsage>> | undefined;
  const scope = await lockEditableDraftScope(
    transaction,
    record.actor,
    record.draftId,
    async (lockedScope) => {
      usage = await lockUsage(transaction, effectivePrivateResourceOwner(record.actor, lockedScope));
      return usage !== undefined;
    },
  );
  if (!scope || !usage) return failure('DRAFT_NOT_EDITABLE');
  const resourceOwnerProfileId = effectivePrivateResourceOwner(record.actor, scope);

  const [existing] = await transaction
    .select()
    .from(workshopImageUploadIntents)
    .where(and(
      eq(workshopImageUploadIntents.ownerProfileId, resourceOwnerProfileId),
      eq(workshopImageUploadIntents.clientRequestId, record.clientRequestId),
    ))
    .for('update');
  if (existing) {
    return existing.state === 'reserved'
      && existing.uploadDeadlineAt > record.createdAt
      && exactIntentReplay(existing, record, scope.packageRecordId, resourceOwnerProfileId)
      ? success(Object.freeze({
          packageRecordId: scope.packageRecordId,
          row: existing,
          expiryOutboxId: null,
        }))
      : failure('UPLOAD_INTENT_STATE_CONFLICT');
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
    ownerProfileId: resourceOwnerProfileId,
    packageRecordId: scope.packageRecordId,
    draftId: record.draftId,
    environment: record.environment,
    resourceKind: record.resourceKind,
    state: 'reserved',
    declaredByteLength: record.declaredByteLength,
    declaredMediaType: record.declaredMediaType,
    reservedBytes: record.reservedBytes,
    privateObjectId: record.privateObjectId,
    uploadDeadlineAt: record.uploadDeadlineAt,
    createdAt: record.createdAt,
    updatedAt: record.createdAt,
  });
  await transaction.update(workshopProfileUsage).set({
    privateBlobReservedBytes: usage.privateBlobReservedBytes + record.reservedBytes,
    updatedAt: record.createdAt,
  }).where(eq(workshopProfileUsage.profileId, resourceOwnerProfileId));
  const expiryHandoff = await scheduleAssetExpiryCleanup(transaction, {
    outboxId: record.expiryOutboxId,
    uploadIntentId: record.uploadIntentId,
    availableAt: record.uploadDeadlineAt,
  });
  if (!expiryHandoff.created) {
    throw new Error('New Workshop upload collided with an existing expiry handoff');
  }
  return success(Object.freeze({
    packageRecordId: scope.packageRecordId,
    row: Object.freeze({
      uploadIntentId: record.uploadIntentId,
      privateObjectId: record.privateObjectId,
      ownerProfileId: resourceOwnerProfileId,
      uploadDeadlineAt: record.uploadDeadlineAt,
    }),
    expiryOutboxId: expiryHandoff.outboxId,
  }));
}

function exactIntentReplay(
  row: UploadIntentRow,
  record: UploadIntentReservationRecord,
  packageRecordId: string,
  resourceOwnerProfileId: string,
): boolean {
  return row.ownerProfileId === resourceOwnerProfileId
    && row.resourceKind === record.resourceKind
    && row.clientRequestId === record.clientRequestId
    && row.packageRecordId === packageRecordId
    && row.draftId === record.draftId
    && row.environment === record.environment
    && row.declaredByteLength === record.declaredByteLength
    && row.declaredMediaType === record.declaredMediaType
    && row.reservedBytes === record.reservedBytes;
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
    && sameNormalizedPrivateImageMetadata(object.metadata, record.metadata);
}

export async function lockClaimLineage(
  transaction: WorkshopDatabaseTransaction,
  claim: UploadLeaseClaim,
  afterPackageLock?: () => Promise<boolean>,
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
  claim: UploadLeaseClaim,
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
            gt(workshopImageUploadIntents.uploadDeadlineAt, validAt),
            sql`${workshopImageUploadIntents.uploadDeadlineAt} > clock_timestamp()`,
          ]),
    ))
    .for('update');
  return intent ?? null;
}

/**
 * Locks the exact active normalization owner without re-checking mutable Draft
 * editability. Failure settlement must still win after submission freezes the
 * Draft, while the stable upload/object lineage and lease remain exact fences.
 */
export async function lockNormalizationSettlementIntent(
  transaction: WorkshopDatabaseTransaction,
  claim: UploadLeaseClaim,
): Promise<UploadIntentRow | null> {
  const [intent] = await transaction
    .select()
    .from(workshopImageUploadIntents)
    .where(and(
      eq(workshopImageUploadIntents.uploadIntentId, claim.uploadIntentId),
      eq(workshopImageUploadIntents.privateObjectId, claim.privateObjectId),
      eq(workshopImageUploadIntents.ownerProfileId, claim.ownerProfileId),
      eq(workshopImageUploadIntents.environment, claim.environment),
      eq(workshopImageUploadIntents.state, 'processing'),
      eq(workshopImageUploadIntents.leaseId, claim.leaseId),
    ))
    .for('update');
  return intent ?? null;
}

export async function lockNormalizationPermit(
  transaction: WorkshopDatabaseTransaction,
  claim: NormalizeImageClaim,
): Promise<NormalizationPermitRow | null> {
  const [permit] = await transaction
    .select()
    .from(workshopImageNormalizationPermits)
    .where(and(
      eq(workshopImageNormalizationPermits.permitId, claim.leaseId),
      eq(workshopImageNormalizationPermits.uploadIntentId, claim.uploadIntentId),
      eq(workshopImageNormalizationPermits.ownerProfileId, claim.ownerProfileId),
      eq(workshopImageNormalizationPermits.environment, claim.environment),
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

export async function acquireNormalizationPermit(
  transaction: WorkshopDatabaseTransaction,
  intent: UploadIntentRow,
  record: Readonly<{
    leaseId: string;
    claimedAt: Date;
  }>,
): Promise<boolean> {
  // Capacity follows the parent intent's one absolute deadline. The permit has
  // no independent TTL or renewal lifecycle.
  await transaction.delete(workshopImageNormalizationPermits).where(exists(
    transaction.select({ value: sql`1` }).from(workshopImageUploadIntents).where(and(
      eq(
        workshopImageUploadIntents.uploadIntentId,
        workshopImageNormalizationPermits.uploadIntentId,
      ),
      or(
        lte(workshopImageUploadIntents.uploadDeadlineAt, record.claimedAt),
        sql`${workshopImageUploadIntents.uploadDeadlineAt} <= clock_timestamp()`,
      ),
    )),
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

type IntentLease = Pick<UploadLeaseClaim, 'uploadIntentId' | 'leaseId'>;

/**
 * Moves a leased intent's reservation onto its just-planned object, so the
 * intent holds no reserved bytes. False means the lease no longer owns it.
 */
export async function transferIntentReservation(
  transaction: WorkshopDatabaseTransaction,
  lease: IntentLease,
  transferredAt: Date,
  expectedReservedBytes?: number,
): Promise<boolean> {
  const [transferred] = await transaction.update(workshopImageUploadIntents).set({
    reservedBytes: 0,
    quotaReleasedAt: transferredAt,
    updatedAt: transferredAt,
  }).where(and(
    eq(workshopImageUploadIntents.uploadIntentId, lease.uploadIntentId),
    eq(workshopImageUploadIntents.state, 'processing'),
    eq(workshopImageUploadIntents.leaseId, lease.leaseId),
    ...(expectedReservedBytes === undefined
      ? []
      : [eq(workshopImageUploadIntents.reservedBytes, expectedReservedBytes)]),
    isNull(workshopImageUploadIntents.quotaReleasedAt),
  )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
  return transferred !== undefined;
}

/**
 * Settles a leased intent as ready while its upload deadline is still open.
 * An intent whose reservation was already transferred must hold no bytes; one
 * resolved without a new object releases its reservation here instead.
 */
export async function markIntentReady(
  transaction: WorkshopDatabaseTransaction,
  lease: IntentLease,
  readyAt: Date,
  settlement: Readonly<{ resolvedPrivateObjectId?: string; releaseReservation?: boolean }> = {},
): Promise<boolean> {
  const [ready] = await transaction.update(workshopImageUploadIntents).set({
    state: 'ready',
    ...(settlement.resolvedPrivateObjectId === undefined
      ? {}
      : { resolvedPrivateObjectId: settlement.resolvedPrivateObjectId }),
    ...(settlement.releaseReservation ? { reservedBytes: 0, quotaReleasedAt: readyAt } : {}),
    readyAt,
    leaseId: null,
    leaseAcquiredAt: null,
    updatedAt: readyAt,
  }).where(and(
    eq(workshopImageUploadIntents.uploadIntentId, lease.uploadIntentId),
    eq(workshopImageUploadIntents.state, 'processing'),
    eq(workshopImageUploadIntents.leaseId, lease.leaseId),
    ...(settlement.releaseReservation ? [] : [eq(workshopImageUploadIntents.reservedBytes, 0)]),
    sql`${workshopImageUploadIntents.uploadDeadlineAt} > clock_timestamp()`,
  )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
  return ready !== undefined;
}

/** Settles a leased intent as failed, releasing whatever it still reserved. */
export async function markIntentFailed(
  transaction: WorkshopDatabaseTransaction,
  intent: Pick<UploadIntentRow, 'uploadIntentId' | 'quotaReleasedAt'>,
  leaseId: string,
  failureCode: WorkshopImageErrorCode,
  failedAt: Date,
): Promise<boolean> {
  const [failed] = await transaction.update(workshopImageUploadIntents).set({
    state: 'failed',
    failureCode,
    reservedBytes: 0,
    quotaReleasedAt: intent.quotaReleasedAt ?? failedAt,
    failedAt,
    leaseId: null,
    leaseAcquiredAt: null,
    updatedAt: failedAt,
  }).where(and(
    eq(workshopImageUploadIntents.uploadIntentId, intent.uploadIntentId),
    eq(workshopImageUploadIntents.state, 'processing'),
    eq(workshopImageUploadIntents.leaseId, leaseId),
  )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
  return failed !== undefined;
}

/** Activates the planned object of exactly this upload once its bytes are written. */
export async function activatePlannedObject(
  transaction: WorkshopDatabaseTransaction,
  record: Readonly<{
    privateObjectId: string;
    sourceUploadIntentId: string;
    packageRecordId: string;
    blobUrl: string;
    etag: string;
    activatedAt: Date;
  }>,
): Promise<PrivateObjectRow | undefined> {
  const [activated] = await transaction.update(workshopPrivateImageObjects).set({
    state: 'active',
    blobUrl: record.blobUrl,
    etag: record.etag,
    unreferencedAt: record.activatedAt,
    updatedAt: record.activatedAt,
  }).where(and(
    eq(workshopPrivateImageObjects.privateObjectId, record.privateObjectId),
    eq(workshopPrivateImageObjects.state, 'planned'),
    eq(workshopPrivateImageObjects.sourceUploadIntentId, record.sourceUploadIntentId),
    eq(workshopPrivateImageObjects.packageRecordId, record.packageRecordId),
  )).returning();
  return activated;
}

/**
 * Hands a failed upload's planned object to deletion and schedules its GC in
 * the same transaction. Returns the outbox id this transaction created.
 */
export async function schedulePlannedObjectDeletion(
  transaction: WorkshopDatabaseTransaction,
  privateObjectId: string,
  gcOutboxId: string,
  deletedAt: Date,
): Promise<string | null> {
  const [pendingDelete] = await transaction.update(workshopPrivateImageObjects).set({
    state: 'pending_delete',
    pendingDeleteAt: deletedAt,
    deleteNextAttemptAt: deletedAt,
    updatedAt: deletedAt,
  }).where(and(
    eq(workshopPrivateImageObjects.privateObjectId, privateObjectId),
    eq(workshopPrivateImageObjects.state, 'planned'),
  )).returning({ privateObjectId: workshopPrivateImageObjects.privateObjectId });
  if (!pendingDelete) throw new Error('Workshop upload failure lost its planned object');
  const handoff = await scheduleAssetGcCleanup(transaction, {
    outboxId: gcOutboxId,
    privateObjectId: pendingDelete.privateObjectId,
    availableAt: deletedAt,
  });
  return handoff.created ? handoff.outboxId : null;
}

function uploadExpiryDueAt(intent: UploadIntentRow): Date | null {
  switch (intent.state) {
    case 'reserved':
    case 'processing':
    case 'ready':
      return intent.uploadDeadlineAt;
    case 'attached':
    case 'failed':
    case 'expired':
      return null;
  }
}

export function classifyExpiredUpload(
  intent: UploadIntentRow,
  record: ExpireUploadRecord,
): Exclude<ExpireUploadResult, Readonly<{ status: 'completed' }>>
  | Readonly<{ status: 'due' }> {
  if (intent.environment !== record.environment) return Object.freeze({ status: 'terminal' });
  const dueAt = uploadExpiryDueAt(intent);
  if (dueAt === null) return Object.freeze({ status: 'terminal' });
  if (
    intent.state === 'processing'
    && intent.uploadDeadlineAt > record.now
  ) {
    return Object.freeze({ status: 'lease_held', retryAt: intent.uploadDeadlineAt });
  }
  if (dueAt > record.now) return Object.freeze({ status: 'not_due', retryAt: dueAt });
  return Object.freeze({ status: 'due' });
}

export function classifyPrivateImageGc(
  object: PrivateObjectRow,
  sourceIntent: UploadIntentRow,
  record: ClaimPrivateImageGcRecord,
): Exclude<PrivateImageGcClaimResult, Readonly<{ status: 'claimed' }>>
  | Readonly<{ status: 'due' }> {
  if (
    object.environment !== record.environment
    || sourceIntent.environment !== record.environment
    || sourceIntent.uploadIntentId !== object.sourceUploadIntentId
    || object.referenceCount !== 0
    || object.quotaReleasedAt !== null
    || object.state !== 'pending_delete'
  ) {
    return Object.freeze({ status: 'terminal' });
  }
  if (
    sourceIntent.state === 'processing'
    && sourceIntent.uploadDeadlineAt > record.now
  ) {
    return Object.freeze({
      status: 'lease_held',
      retryAt: sourceIntent.uploadDeadlineAt,
    });
  }
  if (
    sourceIntent.state === 'ready'
    && sourceIntent.packageRecordId !== null
    && sourceIntent.draftId !== null
  ) {
    return sourceIntent.uploadDeadlineAt > record.now
      ? Object.freeze({ status: 'not_due', retryAt: sourceIntent.uploadDeadlineAt })
      : Object.freeze({ status: 'terminal' });
  }
  if (
    object.deleteLeaseExpiresAt !== null
    && object.deleteLeaseExpiresAt > record.now
  ) {
    return Object.freeze({ status: 'lease_held', retryAt: object.deleteLeaseExpiresAt });
  }
  if (object.deleteNextAttemptAt === null || object.pendingDeleteAt === null) {
    return Object.freeze({ status: 'terminal' });
  }
  return object.deleteNextAttemptAt > record.now
    ? Object.freeze({ status: 'not_due', retryAt: object.deleteNextAttemptAt })
    : Object.freeze({ status: 'due' });
}

export function mapAuthoringFailure(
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
      draftId: workshopImageUploadIntents.draftId,
      packageRecordId: workshopImageUploadIntents.packageRecordId,
      ownerProfileId: workshopImageUploadIntents.ownerProfileId,
      state: workshopImageUploadIntents.state,
      attachmentFingerprint: workshopImageUploadIntents.attachmentFingerprint,
      attachedAssetId: workshopImageUploadIntents.attachedAssetId,
      attachedDraftRevision: workshopImageUploadIntents.attachedDraftRevision,
    })
    .from(workshopImageUploadIntents)
    .where(and(
      eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
      eq(workshopImageUploadIntents.resourceKind, 'image'),
      eq(workshopImageUploadIntents.environment, record.environment),
    ));
  if (!intent?.draftId || intent.state !== 'attached') return null;
  const scope = await readAuthorizedDraftPackageScope(transaction, record.actor, intent.draftId);
  if (!scope || scope.packageRecordId !== intent.packageRecordId
    || intent.ownerProfileId !== effectivePrivateResourceOwner(record.actor, scope)) return null;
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
