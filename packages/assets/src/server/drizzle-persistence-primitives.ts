import 'server-only';

import { workshopAssetId } from '@daoyuan/content/workshop-identity';
import { markExpectedRejection } from '@daoyuan/monitoring/expected-rejection';
import {
  readNormalizedImageRow,
  sameNormalizedPrivateImageMetadata,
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
import { asServerOwnedPathname } from '@daoyuan/blob/workshop';
import {
  workshopImageUploadIntents,
  workshopPackages,
  workshopPrivateImageObjects,
  workshopProfileUsage,
} from '@daoyuan/database/workshop/schema';
import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNull,
  sql,
  type SQL,
} from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import type { AssetDraftPackage, WorkshopAssetDraftPort } from './draft-port';
import type {
  AttachImageRecord,
  BeginImageUploadRecord,
  PrivateImageGcRecord,
  DraftAssetPreviewDescriptor,
  PersistedAttachedImage,
  PersistedPrivateImageObject,
  PlanNormalizedImageRecord,
  PrivateImageGcResult,
  UploadClaim,
  WorkshopImagePersistenceFailure,
  WorkshopImagePersistenceResult,
} from './persistence';

export const failure = (code: WorkshopImageErrorCode): WorkshopImagePersistenceFailure => ({
  ok: false,
  code,
});

// Other paths can map an integrity failure to the same public image code.
export const rejection = (
  code: 'ASSET_NOT_FOUND' | 'DRAFT_NOT_EDITABLE' | 'DRAFT_REVISION_CONFLICT'
    | 'UPLOAD_INTENT_NOT_FOUND' | 'UPLOAD_INTENT_EXPIRED',
): WorkshopImagePersistenceFailure => markExpectedRejection(failure(code));

export function success<Value>(value: Value): WorkshopImagePersistenceResult<Value> {
  return { ok: true, value };
}

type AssetPreviewSource = Pick<
  typeof workshopPrivateImageObjects.$inferSelect,
  | 'pathname'
  | 'blobId'
  | 'sha256'
  | 'mimeType'
  | 'normalizerVersion'
  | 'width'
  | 'height'
  | 'byteLength'
  | 'blurDataUrl'
  | 'etag'
>;

/** Decodes a stored image row, a private object or a release asset; null when it is not a Workshop image. */
export function projectAssetPreview(
  store: DraftAssetPreviewDescriptor['store'],
  source: AssetPreviewSource,
): DraftAssetPreviewDescriptor | null {
  const image = readNormalizedImageRow({ ...source, blurDataURL: source.blurDataUrl });
  if (!image.success || source.etag === null) return null;
  return Object.freeze({
    store,
    // The stored row passed the database's path invariant.
    pathname: asServerOwnedPathname(source.pathname),
    blobId: image.data.blobId,
    sha256: image.data.sha256,
    mimeType: image.data.mimeType,
    width: image.data.width,
    height: image.data.height,
    byteLength: image.data.byteLength,
    etag: source.etag,
  } satisfies DraftAssetPreviewDescriptor);
}

type AfterPackageLock = (scope: AssetDraftPackage) => Effect.Effect<boolean, unknown>;

/** Reads an authorized package scope without taking mutation locks. */
export const readAuthorizedDraftPackageScope = Effect.fn('assets.read-authorized-draft-package-scope')(function* (
  transaction: WorkshopDatabaseTransaction,
  drafts: WorkshopAssetDraftPort,
  actor: WorkshopActor,
  draftId: string,
): Effect.fn.Return<AssetDraftPackage | null, unknown> {
  const scope = yield* awaitPort(drafts.readDraftPackage(transaction, draftId));
  return scope && hasWorkshopPackageMutationCapability(
    actor,
    scope.packageType,
    scope.ownerProfileId,
    'edit_owned_mod',
  ) ? scope : null;
});

/**
 * Locks an editable Draft the actor may mutate, in the package -> workflow ->
 * Draft order; afterPackageLock takes the caller's locks between package and
 * workflow.
 */
export const lockEditableDraftScope = Effect.fn('assets.lock-editable-draft-scope')(function* (
  transaction: WorkshopDatabaseTransaction,
  drafts: WorkshopAssetDraftPort,
  actor: WorkshopActor,
  draftId: string,
  afterPackageLock?: AfterPackageLock,
): Effect.fn.Return<AssetDraftPackage | null, unknown> {
  const located = yield* awaitPort(drafts.locateDraft(transaction, draftId));
  if (!located) return null;
  const lockedPackage = yield* awaitPort(drafts.lockDraftPackage(transaction, located));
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
  if (afterPackageLock && !(yield* afterPackageLock(lockedPackage))) return null;
  if (!(yield* awaitPort(drafts.lockEditableDraftWorkItem(transaction, located, lockedPackage)))) return null;
  return lockedPackage;
});

/** Private resources on MODs belong to the package owner; DLC keeps actor ownership. */
export function effectivePrivateResourceOwner(
  actor: WorkshopActor,
  scope: Pick<AssetDraftPackage, 'ownerProfileId'>,
): string {
  return scope.ownerProfileId ?? actor.profileId;
}

type UploadIntentRow = typeof workshopImageUploadIntents.$inferSelect;
type PrivateObjectRow = typeof workshopPrivateImageObjects.$inferSelect;

export function mapPrivateObject(row: PrivateObjectRow): PersistedPrivateImageObject {
  if (row.resourceKind !== 'image') {
    throw new WorkshopImageError(
      'PRIVATE_IMAGE_NOT_AVAILABLE',
      'The private object is not a Workshop image',
    );
  }
  const image = readNormalizedImageRow({ ...row, blurDataURL: row.blurDataUrl });
  if (!image.success) throw image.error;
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
    metadata: Object.freeze(image.data),
    referenceCount: row.referenceCount,
    quotaReleasedAt: row.quotaReleasedAt,
  });
}

type UploadAddress = Pick<BeginImageUploadRecord, 'actor' | 'environment' | 'uploadIntentId'>;

/** Locate the Draft before acquiring package, usage and workflow locks. */
export const locateUploadIntent = Effect.fn('assets.locate-upload-intent')(function* (
  transaction: WorkshopDatabaseTransaction,
  record: UploadAddress,
  kind: SQL,
) {
  const [intent] = yield* awaitPort(transaction.select({
    packageRecordId: workshopImageUploadIntents.packageRecordId,
    draftId: workshopImageUploadIntents.draftId,
  }).from(workshopImageUploadIntents).where(and(
    eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
    eq(workshopImageUploadIntents.environment, record.environment),
    kind,
  )));
  return intent;
});

/** Recheck the reservation under the intent lock, after the caller locked the editable Draft. */
export const lockReservedUpload = Effect.fn('assets.lock-reserved-upload')(function* (
  transaction: WorkshopDatabaseTransaction,
  record: UploadAddress,
  scope: AssetDraftPackage,
  draftId: string,
  at: Date,
) {
  const [intent] = yield* awaitPort(transaction.select().from(workshopImageUploadIntents).where(and(
    eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
    eq(workshopImageUploadIntents.ownerProfileId, effectivePrivateResourceOwner(record.actor, scope)),
    eq(workshopImageUploadIntents.environment, record.environment),
    eq(workshopImageUploadIntents.packageRecordId, scope.packageRecordId),
    eq(workshopImageUploadIntents.draftId, draftId),
  )).for('update'));
  if (!intent) return rejection('DRAFT_NOT_EDITABLE');
  if (intent.uploadDeadlineAt <= at) return rejection('UPLOAD_INTENT_EXPIRED');
  if (intent.state !== 'reserved' || intent.quotaReleasedAt !== null) return failure('UPLOAD_INTENT_STATE_CONFLICT');
  return success(intent);
});

type UploadIntentReservationRecord = Omit<BeginImageUploadRecord, 'declaredMediaType'> & Readonly<{
  resourceKind: UploadIntentRow['resourceKind'];
  declaredMediaType: string;
}>;

type ReservedUploadIntent = Readonly<{
  packageRecordId: string;
  row: Pick<UploadIntentRow, 'uploadIntentId' | 'privateObjectId' | 'ownerProfileId' | 'uploadDeadlineAt'>;
  /** Present only when this transaction created the first durable expiry handoff. */
  expiryOutboxId: string | null;
}>;

export const lockUploadScope = Effect.fn('assets.lock-upload-scope')(function* (
  transaction: WorkshopDatabaseTransaction,
  drafts: WorkshopAssetDraftPort,
  record: Pick<UploadIntentReservationRecord, 'actor' | 'draftId'>,
) {
  let usage: Effect.Success<ReturnType<typeof lockUsage>> | undefined;
  const scope = yield* lockEditableDraftScope(
    transaction,
    drafts,
    record.actor,
    record.draftId,
    (lockedScope) => Effect.gen(function* () {
      usage = yield* lockUsage(transaction, effectivePrivateResourceOwner(record.actor, lockedScope));
      return usage !== undefined;
    }),
  );
  return scope && usage ? { scope, usage } : null;
});

/**
 * Admits one upload intent of any resource kind: locks the editable Draft and
 * its owner's usage, replays an exact pending request, enforces the private
 * quota for the kind's reservation and schedules the intent's expiry.
 */
export const reserveUploadIntent = Effect.fn('assets.reserve-upload-intent')(function* (
  transaction: WorkshopDatabaseTransaction,
  drafts: WorkshopAssetDraftPort,
  record: UploadIntentReservationRecord,
): Effect.fn.Return<WorkshopImagePersistenceResult<ReservedUploadIntent>, unknown> {
  const locked = yield* lockUploadScope(transaction, drafts, record);
  if (!locked) return failure('DRAFT_NOT_EDITABLE');
  return yield* reserveLockedUploadIntent(transaction, record, locked);
});

/** Server-prepared content can check for reuse under the same locks before reserving bytes. */
export const reserveLockedUploadIntent = Effect.fn('assets.reserve-locked-upload-intent')(function* (
  transaction: WorkshopDatabaseTransaction,
  record: UploadIntentReservationRecord,
  locked: NonNullable<Effect.Success<ReturnType<typeof lockUploadScope>>>,
): Effect.fn.Return<WorkshopImagePersistenceResult<ReservedUploadIntent>, unknown> {
  const { scope, usage } = locked;
  const resourceOwnerProfileId = effectivePrivateResourceOwner(record.actor, scope);

  const [existing] = yield* awaitPort(transaction
    .select()
    .from(workshopImageUploadIntents)
    .where(and(
      eq(workshopImageUploadIntents.ownerProfileId, resourceOwnerProfileId),
      eq(workshopImageUploadIntents.clientRequestId, record.clientRequestId),
    ))
    .for('update'));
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

  yield* awaitPort(transaction.insert(workshopImageUploadIntents).values({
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
  }));
  yield* awaitPort(transaction.update(workshopProfileUsage).set({
    privateBlobReservedBytes: usage.privateBlobReservedBytes + record.reservedBytes,
    updatedAt: record.createdAt,
  }).where(eq(workshopProfileUsage.profileId, resourceOwnerProfileId)));
  const expiryHandoff = yield* awaitPort(scheduleAssetExpiryCleanup(transaction, {
    outboxId: record.expiryOutboxId,
    uploadIntentId: record.uploadIntentId,
    availableAt: record.uploadDeadlineAt,
  }));
  if (!expiryHandoff.created) {
    return yield* Effect.fail(new Error('New Workshop upload collided with an existing expiry handoff'));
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
});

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

/**
 * Locks an upload claim's package and then its still-editable Draft's
 * workflow and Draft; afterPackageLock takes the caller's locks between them.
 */
export const lockClaimLineage = Effect.fn('assets.lock-claim-lineage')(function* (
  transaction: WorkshopDatabaseTransaction,
  drafts: WorkshopAssetDraftPort,
  claim: UploadClaim,
  afterPackageLock?: () => Effect.Effect<boolean, unknown>,
): Effect.fn.Return<boolean, unknown> {
  if (!(yield* awaitPort(drafts.lockDraftPackage(transaction, claim)))) return false;
  if (afterPackageLock && !(yield* afterPackageLock())) return false;
  return yield* awaitPort(drafts.lockEditableDraftOfPackage(transaction, claim));
});

/**
 * Locks a claim's lineage with its owner's usage ledger between the package
 * and Draft locks. Null means the lineage or ledger is no longer lockable.
 */
export const lockClaimLineageAndUsage = Effect.fn('assets.lock-claim-lineage-and-usage')(function* (
  transaction: WorkshopDatabaseTransaction,
  drafts: WorkshopAssetDraftPort,
  claim: UploadClaim,
) {
  let usage: Effect.Success<ReturnType<typeof lockUsage>> | undefined;
  const locked = yield* lockClaimLineage(transaction, drafts, claim, () => Effect.gen(function* () {
    usage = yield* lockUsage(transaction, claim.ownerProfileId);
    return usage !== undefined;
  }));
  return locked && usage ? usage : null;
});

/** Locks the claim's exact processing upload; the caller holds its lineage from lockClaimLineage. */
export const lockClaimIntent = Effect.fn('assets.lock-claim-intent')(function* (
  transaction: WorkshopDatabaseTransaction,
  claim: UploadClaim,
  validAt?: Date,
): Effect.fn.Return<UploadIntentRow | null, unknown> {
  const [intent] = yield* awaitPort(transaction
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
      ...(validAt === undefined
        ? []
        : [
            gt(workshopImageUploadIntents.uploadDeadlineAt, validAt),
            sql`${workshopImageUploadIntents.uploadDeadlineAt} > clock_timestamp()`,
          ]),
    ))
    .for('update'));
  return intent ?? null;
});

/**
 * Locks the exact processing upload without re-checking mutable Draft
 * editability. Failure settlement must still win after submission freezes the
 * Draft, while the stable upload/object lineage remains the exact fence.
 */
export const lockNormalizationSettlementIntent = Effect.fn('assets.lock-normalization-settlement-intent')(function* (
  transaction: WorkshopDatabaseTransaction,
  claim: UploadClaim,
): Effect.fn.Return<UploadIntentRow | null, unknown> {
  const [intent] = yield* awaitPort(transaction
    .select()
    .from(workshopImageUploadIntents)
    .where(and(
      eq(workshopImageUploadIntents.uploadIntentId, claim.uploadIntentId),
      eq(workshopImageUploadIntents.privateObjectId, claim.privateObjectId),
      eq(workshopImageUploadIntents.ownerProfileId, claim.ownerProfileId),
      eq(workshopImageUploadIntents.environment, claim.environment),
      eq(workshopImageUploadIntents.state, 'processing'),
    ))
    .for('update'));
  return intent ?? null;
});

export const lockUsage = Effect.fn('assets.lock-usage')(function* (
  transaction: WorkshopDatabaseTransaction,
  profileId: string,
) {
  const [usage] = yield* awaitPort(transaction
    .select({
      unpublishedPrivateBlobBytes: workshopProfileUsage.unpublishedPrivateBlobBytes,
      privateBlobReservedBytes: workshopProfileUsage.privateBlobReservedBytes,
    })
    .from(workshopProfileUsage)
    .where(eq(workshopProfileUsage.profileId, profileId))
    .for('update'));
  return usage;
});

export type LockedUsageLedger = Readonly<{
  profileId: string;
  unpublishedContentBytes: number;
  unpublishedPrivateBlobBytes: number;
  privateBlobReservedBytes: number;
}>;

/**
 * Locks the profiles' usage rows in ID order, the one order every transaction
 * takes them in. A profile without a ledger is absent from the result.
 */
export const lockUsageLedgers = Effect.fn('assets.lock-usage-ledgers')(function* (
  transaction: WorkshopDatabaseTransaction,
  profileIds: readonly string[],
): Effect.fn.Return<Map<string, LockedUsageLedger>, unknown> {
  const sortedProfileIds = [...new Set(profileIds)].sort();
  if (sortedProfileIds.length === 0) return new Map();
  const usages = yield* awaitPort(transaction
    .select({
      profileId: workshopProfileUsage.profileId,
      unpublishedContentBytes: workshopProfileUsage.unpublishedContentBytes,
      unpublishedPrivateBlobBytes: workshopProfileUsage.unpublishedPrivateBlobBytes,
      privateBlobReservedBytes: workshopProfileUsage.privateBlobReservedBytes,
    })
    .from(workshopProfileUsage)
    .where(inArray(workshopProfileUsage.profileId, sortedProfileIds))
    .orderBy(asc(workshopProfileUsage.profileId))
    .for('update'));
  return new Map(usages.map((usage) => [usage.profileId, usage]));
});

/** The ledgers a package's quota touches: required profiles and every private object owner. */
export const readPackageUsageProfileIds = Effect.fn('assets.read-package-usage-profile-ids')(function* (
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
  requiredProfileIds: readonly string[],
): Effect.fn.Return<readonly string[], unknown> {
  const owners = yield* awaitPort(transaction
    .selectDistinct({ profileId: workshopPrivateImageObjects.ownerProfileId })
    .from(workshopPrivateImageObjects)
    .where(eq(workshopPrivateImageObjects.packageRecordId, packageRecordId)));
  return [...new Set([...requiredProfileIds, ...owners.map(({ profileId }) => profileId)])].sort();
});

/** Shared maintenance order: package rows, then all owner usage rows in lexical order. */
export const lockMaintenanceLedgers = Effect.fn('assets.lock-maintenance-ledgers')(function* (
  transaction: WorkshopDatabaseTransaction,
  packageRecordIds: readonly string[],
  profileIds: readonly string[],
): Effect.fn.Return<Map<string, LockedUsageLedger>, unknown> {
  const sortedPackageIds = [...new Set(packageRecordIds)].sort();
  if (sortedPackageIds.length > 0) {
    yield* awaitPort(transaction
      .select({ packageRecordId: workshopPackages.packageRecordId })
      .from(workshopPackages)
      .where(inArray(workshopPackages.packageRecordId, sortedPackageIds))
      .orderBy(asc(workshopPackages.packageRecordId))
      .for('update'));
  }
  return yield* lockUsageLedgers(transaction, profileIds);
});

type ProcessingIntent = Pick<UploadClaim, 'uploadIntentId'>;

/**
 * Moves a processing intent's reservation onto its just-planned object, so
 * the intent holds no reserved bytes. False means it is no longer processing.
 */
export const transferIntentReservation = Effect.fn('assets.transfer-intent-reservation')(function* (
  transaction: WorkshopDatabaseTransaction,
  intent: ProcessingIntent,
  transferredAt: Date,
  expectedReservedBytes?: number,
): Effect.fn.Return<boolean, unknown> {
  const [transferred] = yield* awaitPort(transaction.update(workshopImageUploadIntents).set({
    reservedBytes: 0,
    quotaReleasedAt: transferredAt,
    updatedAt: transferredAt,
  }).where(and(
    eq(workshopImageUploadIntents.uploadIntentId, intent.uploadIntentId),
    eq(workshopImageUploadIntents.state, 'processing'),
    ...(expectedReservedBytes === undefined
      ? []
      : [eq(workshopImageUploadIntents.reservedBytes, expectedReservedBytes)]),
    isNull(workshopImageUploadIntents.quotaReleasedAt),
  )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId }));
  return transferred !== undefined;
});

/**
 * Settles a processing intent as ready while its upload deadline is still open.
 * An intent whose reservation was already transferred must hold no bytes; one
 * resolved without a new object releases its reservation here instead.
 */
export const markIntentReady = Effect.fn('assets.mark-intent-ready')(function* (
  transaction: WorkshopDatabaseTransaction,
  intent: ProcessingIntent,
  readyAt: Date,
  settlement: Readonly<{ resolvedPrivateObjectId?: string; releaseReservation?: boolean }> = {},
): Effect.fn.Return<boolean, unknown> {
  const [ready] = yield* awaitPort(transaction.update(workshopImageUploadIntents).set({
    state: 'ready',
    ...(settlement.resolvedPrivateObjectId === undefined
      ? {}
      : { resolvedPrivateObjectId: settlement.resolvedPrivateObjectId }),
    ...(settlement.releaseReservation ? { reservedBytes: 0, quotaReleasedAt: readyAt } : {}),
    readyAt,
    updatedAt: readyAt,
  }).where(and(
    eq(workshopImageUploadIntents.uploadIntentId, intent.uploadIntentId),
    eq(workshopImageUploadIntents.state, 'processing'),
    ...(settlement.releaseReservation ? [] : [eq(workshopImageUploadIntents.reservedBytes, 0)]),
    sql`${workshopImageUploadIntents.uploadDeadlineAt} > clock_timestamp()`,
  )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId }));
  return ready !== undefined;
});

/** Settles a processing intent as failed, releasing whatever it still reserved. */
export const markIntentFailed = Effect.fn('assets.mark-intent-failed')(function* (
  transaction: WorkshopDatabaseTransaction,
  intent: Pick<UploadIntentRow, 'uploadIntentId' | 'quotaReleasedAt'>,
  failureCode: WorkshopImageErrorCode,
  failedAt: Date,
): Effect.fn.Return<boolean, unknown> {
  const [failed] = yield* awaitPort(transaction.update(workshopImageUploadIntents).set({
    state: 'failed',
    failureCode,
    reservedBytes: 0,
    quotaReleasedAt: intent.quotaReleasedAt ?? failedAt,
    failedAt,
    updatedAt: failedAt,
  }).where(and(
    eq(workshopImageUploadIntents.uploadIntentId, intent.uploadIntentId),
    eq(workshopImageUploadIntents.state, 'processing'),
  )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId }));
  return failed !== undefined;
});

/** Activates the planned object of exactly this upload once its bytes are written. */
export const activatePlannedObject = Effect.fn('assets.activate-planned-object')(function* (
  transaction: WorkshopDatabaseTransaction,
  record: Readonly<{
    privateObjectId: string;
    sourceUploadIntentId: string;
    packageRecordId: string;
    blobUrl: string;
    etag: string;
    activatedAt: Date;
  }>,
): Effect.fn.Return<PrivateObjectRow | undefined, unknown> {
  const [activated] = yield* awaitPort(transaction.update(workshopPrivateImageObjects).set({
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
  )).returning());
  return activated;
});

/**
 * Hands a failed upload's planned object to deletion and schedules its GC in
 * the same transaction. Returns the outbox id this transaction created.
 */
export const schedulePlannedObjectDeletion = Effect.fn('assets.schedule-planned-object-deletion')(function* (
  transaction: WorkshopDatabaseTransaction,
  privateObjectId: string,
  gcOutboxId: string,
  deletedAt: Date,
): Effect.fn.Return<string | null, unknown> {
  const [pendingDelete] = yield* awaitPort(transaction.update(workshopPrivateImageObjects).set({
    state: 'pending_delete',
    pendingDeleteAt: deletedAt,
    updatedAt: deletedAt,
  }).where(and(
    eq(workshopPrivateImageObjects.privateObjectId, privateObjectId),
    eq(workshopPrivateImageObjects.state, 'planned'),
  )).returning({ privateObjectId: workshopPrivateImageObjects.privateObjectId }));
  if (!pendingDelete) return yield* Effect.fail(new Error('Workshop upload failure lost its planned object'));
  const handoff = yield* awaitPort(scheduleAssetGcCleanup(transaction, {
    outboxId: gcOutboxId,
    privateObjectId: pendingDelete.privateObjectId,
    availableAt: deletedAt,
  }));
  return handoff.created ? handoff.outboxId : null;
});

export function classifyPrivateImageGc(
  object: PrivateObjectRow,
  sourceIntent: UploadIntentRow,
  record: PrivateImageGcRecord,
): Extract<PrivateImageGcResult, Readonly<{ status: 'terminal' | 'not_due' }>>
  | Readonly<{ status: 'due' }> {
  // The caller reads the object in the record's environment and its source
  // intent by the object's lineage. A pending_delete row has no references,
  // unreleased quota and a pending-delete time by its CHECK constraints.
  if (object.state !== 'pending_delete') return Object.freeze({ status: 'terminal' });
  if (
    sourceIntent.state === 'processing'
    && sourceIntent.uploadDeadlineAt > record.now
  ) {
    return Object.freeze({
      status: 'not_due',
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
  return Object.freeze({ status: 'due' });
}

export function mapAuthoringFailure(
  code: string,
): WorkshopImagePersistenceFailure {
  if (code === 'DRAFT_REVISION_CONFLICT' || code === 'DRAFT_NOT_EDITABLE') return rejection(code);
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

export const readAttachmentReplay = Effect.fn('assets.read-attachment-replay')(function* (
  transaction: WorkshopDatabaseTransaction,
  drafts: WorkshopAssetDraftPort,
  record: AttachImageRecord,
): Effect.fn.Return<WorkshopImagePersistenceResult<PersistedAttachedImage> | null, unknown> {
  const [intent] = yield* awaitPort(transaction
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
    )));
  if (!intent?.draftId || intent.state !== 'attached') return null;
  const scope = yield* readAuthorizedDraftPackageScope(transaction, drafts, record.actor, intent.draftId);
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
      assetId: workshopAssetId(intent.attachedAssetId),
      revision: intent.attachedDraftRevision,
    }),
    gcOutboxId: null,
  }));
});
