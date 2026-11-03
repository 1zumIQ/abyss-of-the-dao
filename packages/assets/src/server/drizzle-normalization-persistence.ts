import 'server-only';

import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES,
  WorkshopImageError,
  workshopSourceImageMediaTypeSchema,
} from '@daoyuan/domain/assets';
import { scheduleAssetGcCleanup } from '@daoyuan/database/workshop/cleanup-outbox';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopImageNormalizationPermits,
  workshopImageUploadIntents,
  workshopPrivateImageObjects,
  workshopProfileUsage,
} from '@daoyuan/database/workshop/schema';
import { and, eq, isNull, sql } from 'drizzle-orm';

import {
  acquireNormalizationPermit,
  failure,
  lockClaimIntent,
  lockClaimLineage,
  lockEditableDraftScope,
  lockMaintenanceLedgers,
  lockNormalizationPermit,
  lockNormalizationSettlementIntent,
  lockUsage,
  mapPrivateObject,
  sameObjectPlan,
  success,
} from './drizzle-persistence-primitives';
import { expireDrizzleWorkshopImageUpload } from './drizzle-expiry-persistence';
import type { WorkshopImageNormalizationPersistence } from './persistence';

export function createDrizzleWorkshopImageNormalizationPersistence():
WorkshopImageNormalizationPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    async authorizeNormalization(transaction, record) {
      const [preliminaryIntent] = await transaction
        .select()
        .from(workshopImageUploadIntents)
        .where(and(
          eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
          eq(workshopImageUploadIntents.resourceKind, 'image'),
          eq(workshopImageUploadIntents.ownerProfileId, record.actor.profileId),
          eq(workshopImageUploadIntents.environment, record.environment),
        ));
      if (!preliminaryIntent) return failure('UPLOAD_INTENT_NOT_FOUND');
      if (preliminaryIntent.packageRecordId === null || preliminaryIntent.draftId === null) {
        return failure('DRAFT_NOT_EDITABLE');
      }
      const scope = await lockEditableDraftScope(
        transaction,
        record.actor,
        preliminaryIntent.draftId,
      );
      if (!scope || scope.packageRecordId !== preliminaryIntent.packageRecordId) {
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
          eq(workshopImageUploadIntents.draftId, preliminaryIntent.draftId),
        ))
        .for('update');
      if (!intent) return failure('DRAFT_NOT_EDITABLE');
      if (intent.uploadDeadlineAt <= record.authorizedAt) {
        return failure('UPLOAD_INTENT_EXPIRED');
      }
      if (intent.state !== 'reserved' || intent.quotaReleasedAt !== null) {
        return failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      return success(Object.freeze({
        uploadIntentId: intent.uploadIntentId,
        declaredByteLength: intent.declaredByteLength,
        declaredMediaType: workshopSourceImageMediaTypeSchema.parse(intent.declaredMediaType),
        uploadDeadlineAt: intent.uploadDeadlineAt,
      }));
    },

    async rejectNormalization(transaction, record) {
      const result = await expireDrizzleWorkshopImageUpload(transaction, {
        environment: record.environment,
        uploadIntentId: record.uploadIntentId,
        now: record.rejectedAt,
        gcOutboxId: record.gcOutboxId,
        cause: 'cancel',
        ownerProfileId: record.actor.profileId,
        expectedStates: ['reserved'],
      });
      if (result.status === 'not_found') return failure('UPLOAD_INTENT_NOT_FOUND');
      if (result.status !== 'completed') return failure('UPLOAD_INTENT_STATE_CONFLICT');
      return success(Object.freeze({ gcOutboxId: result.gcOutboxId }));
    },

    async claimNormalization(transaction, record) {
      const [preliminaryIntent] = await transaction
        .select()
        .from(workshopImageUploadIntents)
        .where(and(
          eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
          eq(workshopImageUploadIntents.resourceKind, 'image'),
          eq(workshopImageUploadIntents.ownerProfileId, record.actor.profileId),
          eq(workshopImageUploadIntents.environment, record.environment),
        ));
      if (!preliminaryIntent) return failure('UPLOAD_INTENT_NOT_FOUND');
      if (preliminaryIntent.packageRecordId === null || preliminaryIntent.draftId === null) {
        return failure('DRAFT_NOT_EDITABLE');
      }
      let usage: Awaited<ReturnType<typeof lockUsage>> | undefined;
      const scope = await lockEditableDraftScope(
        transaction,
        record.actor,
        preliminaryIntent.draftId,
        async () => {
          usage = await lockUsage(transaction, record.actor.profileId);
          return usage !== undefined;
        },
      );
      if (
        !scope
        || scope.packageRecordId !== preliminaryIntent.packageRecordId
        || !usage
      ) {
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
          eq(workshopImageUploadIntents.draftId, preliminaryIntent.draftId),
        ))
        .for('update');
      if (!intent) return failure('DRAFT_NOT_EDITABLE');
      if (intent.uploadDeadlineAt <= record.claimedAt) {
        return failure('UPLOAD_INTENT_EXPIRED');
      }
      if (intent.state !== 'reserved' || intent.quotaReleasedAt !== null) {
        return failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      if (
        intent.declaredByteLength !== record.receivedByteLength
        || intent.declaredMediaType !== record.receivedMediaType
      ) {
        return failure(intent.declaredByteLength !== record.receivedByteLength
          ? 'UPLOAD_DECLARED_SIZE_MISMATCH'
          : 'SOURCE_MEDIA_TYPE_MISMATCH');
      }
      const [existingObject] = await transaction
        .select({ privateObjectId: workshopPrivateImageObjects.privateObjectId })
        .from(workshopPrivateImageObjects)
        .where(eq(workshopPrivateImageObjects.privateObjectId, intent.privateObjectId))
        .for('update');
      if (existingObject) return failure('UPLOAD_INTENT_STATE_CONFLICT');
      const expectedReservedBytes = intent.declaredByteLength
        + WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES;
      if (
        intent.reservedBytes !== expectedReservedBytes
        || usage.privateBlobReservedBytes < intent.declaredByteLength
      ) {
        return failure('PRIVATE_BLOB_QUOTA_EXCEEDED');
      }
      if (!await acquireNormalizationPermit(transaction, intent, record)) {
        return failure('NORMALIZATION_CAPACITY_EXCEEDED');
      }
      const [claimed] = await transaction.update(workshopImageUploadIntents).set({
        state: 'processing',
        reservedBytes: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
        leaseId: record.leaseId,
        leaseAcquiredAt: record.claimedAt,
        attemptCount: intent.attemptCount + 1,
        updatedAt: record.claimedAt,
      }).where(and(
        eq(workshopImageUploadIntents.uploadIntentId, intent.uploadIntentId),
        eq(workshopImageUploadIntents.state, 'reserved'),
        isNull(workshopImageUploadIntents.leaseId),
      )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
      if (!claimed) {
        throw new Error('Workshop normalization permit admission lost its intent lock');
      }
      await transaction.update(workshopProfileUsage).set({
        privateBlobReservedBytes:
          usage.privateBlobReservedBytes - intent.declaredByteLength,
        updatedAt: record.claimedAt,
      }).where(eq(workshopProfileUsage.profileId, intent.ownerProfileId));

      return success(Object.freeze({
        kind: 'claimed' as const,
        uploadIntentId: intent.uploadIntentId,
        leaseId: record.leaseId,
        ownerProfileId: intent.ownerProfileId,
        packageRecordId: scope.packageRecordId,
        draftId: preliminaryIntent.draftId,
        privateObjectId: intent.privateObjectId,
        environment: intent.environment,
        declaredByteLength: intent.declaredByteLength,
        declaredMediaType: workshopSourceImageMediaTypeSchema.parse(intent.declaredMediaType),
        uploadDeadlineAt: intent.uploadDeadlineAt,
      }));
    },

    async planNormalizedImage(transaction, record) {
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
        record.plannedAt,
      );
      if (!intent) return failure('UPLOAD_INTENT_STATE_CONFLICT');
      if (!await lockNormalizationPermit(transaction, record.claim)) {
        return failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      const [existing] = await transaction
        .select()
        .from(workshopPrivateImageObjects)
        .where(eq(workshopPrivateImageObjects.privateObjectId, record.claim.privateObjectId))
        .for('update');
      if (existing) {
        const mapped = mapPrivateObject(existing);
        return intent.reservedBytes === 0
          && intent.quotaReleasedAt !== null
          && sameObjectPlan(mapped, record)
          ? success(mapped)
          : failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      if (
        intent.reservedBytes !== WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES
        || usage.privateBlobReservedBytes < WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES
      ) {
        return failure('PRIVATE_BLOB_QUOTA_EXCEEDED');
      }
      const nextReserved = usage.privateBlobReservedBytes
        - WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES;
      const nextPrivate = usage.unpublishedPrivateBlobBytes + record.metadata.byteLength;
      if (nextPrivate + nextReserved > WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES) {
        return failure('PRIVATE_BLOB_QUOTA_EXCEEDED');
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
      await transaction.update(workshopProfileUsage).set({
        privateBlobReservedBytes: nextReserved,
        unpublishedPrivateBlobBytes: nextPrivate,
        updatedAt: record.plannedAt,
      }).where(eq(workshopProfileUsage.profileId, record.claim.ownerProfileId));
      const [transferred] = await transaction.update(workshopImageUploadIntents).set({
        reservedBytes: 0,
        quotaReleasedAt: record.plannedAt,
        updatedAt: record.plannedAt,
      }).where(and(
        eq(workshopImageUploadIntents.uploadIntentId, record.claim.uploadIntentId),
        eq(workshopImageUploadIntents.state, 'processing'),
        eq(workshopImageUploadIntents.leaseId, record.claim.leaseId),
        eq(workshopImageUploadIntents.reservedBytes, WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES),
        isNull(workshopImageUploadIntents.quotaReleasedAt),
      )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
      if (!transferred) {
        throw new Error('Workshop normalized image plan lost its reservation transfer');
      }
      const [planned] = await transaction
        .select()
        .from(workshopPrivateImageObjects)
        .where(eq(workshopPrivateImageObjects.privateObjectId, record.claim.privateObjectId));
      return planned ? success(mapPrivateObject(planned)) : failure('NORMALIZATION_FAILED');
    },

    async finalizeNormalization(transaction, record) {
      if (!await lockClaimLineage(transaction, record.claim)) {
        return failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      const intent = await lockClaimIntent(
        transaction,
        record.claim,
        true,
      );
      if (!intent) return failure('UPLOAD_INTENT_STATE_CONFLICT');
      const [deadline] = await transaction.select({
        open: sql<boolean>`
          ${workshopImageUploadIntents.uploadDeadlineAt} > clock_timestamp()
        `,
      }).from(workshopImageUploadIntents).where(eq(
        workshopImageUploadIntents.uploadIntentId,
        intent.uploadIntentId,
      )).limit(1);
      if (
        record.completedAt >= intent.uploadDeadlineAt
        || deadline?.open !== true
      ) {
        return failure('UPLOAD_INTENT_EXPIRED');
      }
      if (!await lockNormalizationPermit(transaction, record.claim)) {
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
      if (
        !object
        || object.state !== 'planned'
        || object.quotaReleasedAt !== null
        || intent.reservedBytes !== 0
        || intent.quotaReleasedAt === null
      ) {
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
      const [releasedPermit] = await transaction.delete(
        workshopImageNormalizationPermits,
      ).where(and(
        eq(workshopImageNormalizationPermits.permitId, record.claim.leaseId),
        eq(workshopImageNormalizationPermits.uploadIntentId, record.claim.uploadIntentId),
      )).returning({ permitId: workshopImageNormalizationPermits.permitId });
      if (!releasedPermit) {
        throw new Error('Workshop normalization finalization lost its permit');
      }
      const [ready] = await transaction.update(workshopImageUploadIntents).set({
        state: 'ready',
        readyAt: record.completedAt,
        leaseId: null,
        leaseAcquiredAt: null,
        updatedAt: record.completedAt,
      }).where(and(
        eq(workshopImageUploadIntents.uploadIntentId, intent.uploadIntentId),
        eq(workshopImageUploadIntents.state, 'processing'),
        eq(workshopImageUploadIntents.leaseId, record.claim.leaseId),
        eq(workshopImageUploadIntents.reservedBytes, 0),
        sql`${workshopImageUploadIntents.uploadDeadlineAt} > clock_timestamp()`,
      )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
      if (!ready) throw new WorkshopImageError(
        'UPLOAD_INTENT_EXPIRED',
        'The normalized image upload expired before finalization committed',
      );
      return success(Object.freeze({
        metadata: mapPrivateObject(activated).metadata,
      }));
    },

    async failNormalization(transaction, record) {
      const [preliminaryIntent] = await transaction
        .select({ packageRecordId: workshopImageUploadIntents.packageRecordId })
        .from(workshopImageUploadIntents)
        .where(and(
          eq(workshopImageUploadIntents.uploadIntentId, record.claim.uploadIntentId),
          eq(workshopImageUploadIntents.privateObjectId, record.claim.privateObjectId),
          eq(workshopImageUploadIntents.ownerProfileId, record.claim.ownerProfileId),
          eq(workshopImageUploadIntents.environment, record.claim.environment),
          eq(workshopImageUploadIntents.state, 'processing'),
          eq(workshopImageUploadIntents.leaseId, record.claim.leaseId),
        ));
      if (!preliminaryIntent) {
        return failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      const ledgers = await lockMaintenanceLedgers(
        transaction,
        preliminaryIntent.packageRecordId === null ? [] : [preliminaryIntent.packageRecordId],
        [record.claim.ownerProfileId],
      );
      const usage = ledgers.get(record.claim.ownerProfileId);
      if (!usage) return failure('PRIVATE_BLOB_QUOTA_EXCEEDED');
      const intent = await lockNormalizationSettlementIntent(transaction, record.claim);
      if (!intent) return failure('UPLOAD_INTENT_STATE_CONFLICT');
      if (!await lockNormalizationPermit(transaction, record.claim)) {
        return failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      const [plannedObject] = await transaction
        .select({
          privateObjectId: workshopPrivateImageObjects.privateObjectId,
          sourceUploadIntentId: workshopPrivateImageObjects.sourceUploadIntentId,
          ownerProfileId: workshopPrivateImageObjects.ownerProfileId,
          environment: workshopPrivateImageObjects.environment,
          state: workshopPrivateImageObjects.state,
          referenceCount: workshopPrivateImageObjects.referenceCount,
          quotaReleasedAt: workshopPrivateImageObjects.quotaReleasedAt,
        })
        .from(workshopPrivateImageObjects)
        .where(eq(workshopPrivateImageObjects.privateObjectId, record.claim.privateObjectId))
        .for('update');
      if (
        plannedObject
        && (
          plannedObject.sourceUploadIntentId !== record.claim.uploadIntentId
          || plannedObject.privateObjectId !== record.claim.privateObjectId
          || plannedObject.ownerProfileId !== record.claim.ownerProfileId
          || plannedObject.environment !== record.claim.environment
          || plannedObject.state !== 'planned'
          || plannedObject.referenceCount !== 0
          || plannedObject.quotaReleasedAt !== null
          || intent.reservedBytes !== 0
        )
      ) {
        return failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      const releasedHeadroom = plannedObject ? 0 : WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES;
      if (
        intent.reservedBytes !== releasedHeadroom
        || usage.privateBlobReservedBytes < releasedHeadroom
      ) {
        return failure('PRIVATE_BLOB_QUOTA_EXCEEDED');
      }
      if (releasedHeadroom > 0) {
        await transaction.update(workshopProfileUsage).set({
          privateBlobReservedBytes: usage.privateBlobReservedBytes - releasedHeadroom,
          updatedAt: record.failedAt,
        }).where(eq(workshopProfileUsage.profileId, intent.ownerProfileId));
      }
      const [failed] = await transaction.update(workshopImageUploadIntents).set({
        state: 'failed',
        failureCode: record.failureCode,
        reservedBytes: 0,
        quotaReleasedAt: intent.quotaReleasedAt ?? record.failedAt,
        failedAt: record.failedAt,
        leaseId: null,
        leaseAcquiredAt: null,
        updatedAt: record.failedAt,
      }).where(and(
        eq(workshopImageUploadIntents.uploadIntentId, intent.uploadIntentId),
        eq(workshopImageUploadIntents.state, 'processing'),
        eq(workshopImageUploadIntents.leaseId, record.claim.leaseId),
      )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
      if (!failed) throw new Error('Workshop normalization failure lost its intent lock');
      const [releasedPermit] = await transaction.delete(
        workshopImageNormalizationPermits,
      ).where(and(
        eq(workshopImageNormalizationPermits.permitId, record.claim.leaseId),
        eq(workshopImageNormalizationPermits.uploadIntentId, record.claim.uploadIntentId),
      )).returning({ permitId: workshopImageNormalizationPermits.permitId });
      if (!releasedPermit) throw new Error('Workshop normalization failure lost its permit');

      let gcOutboxId: string | null = null;
      if (plannedObject) {
        const [pendingDelete] = await transaction.update(workshopPrivateImageObjects).set({
          state: 'pending_delete',
          pendingDeleteAt: record.failedAt,
          deleteNextAttemptAt: record.failedAt,
          updatedAt: record.failedAt,
        }).where(and(
          eq(workshopPrivateImageObjects.privateObjectId, plannedObject.privateObjectId),
          eq(workshopPrivateImageObjects.state, 'planned'),
        )).returning({ privateObjectId: workshopPrivateImageObjects.privateObjectId });
        if (!pendingDelete) {
          throw new Error('Workshop normalization failure lost its planned object');
        }
        const gcHandoff = await scheduleAssetGcCleanup(transaction, {
          outboxId: record.gcOutboxId,
          privateObjectId: pendingDelete.privateObjectId,
          availableAt: record.failedAt,
        });
        gcOutboxId = gcHandoff.created ? gcHandoff.outboxId : null;
      }
      return success(Object.freeze({ gcOutboxId }));
    },
  } satisfies WorkshopImageNormalizationPersistence<WorkshopDatabaseTransaction>);
}
