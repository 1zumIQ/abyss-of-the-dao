import 'server-only';

import {
  WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  workshopSourceImageMediaTypeSchema,
} from '@/modules/assets/domain';
import type { WorkshopDatabaseTransaction } from '@/platform/database/server/client';
import { scheduleAssetGcCleanup } from '@/modules/cleanup/server/outbox';
import {
  workshopImageNormalizationPermits,
  workshopImageUploadIntents,
  workshopPrivateImageObjects,
  workshopProfileUsage,
} from '@/platform/database/schema';
import {
  and,
  eq,
  isNull,
} from 'drizzle-orm';

import {
  acquireNormalizationPermit,
  asServerOwnedPathname,
  failure,
  lockClaimIntent,
  lockClaimLineage,
  lockEditableDraftScope,
  lockNormalizationPermit,
  lockUsage,
  mapPrivateObject,
  mapReadyClaim,
  recordDrizzleWorkshopImageUploadCallback,
  sameObjectPlan,
  success,
} from './drizzle-persistence-primitives';
import type {
  ReservedImageClaim,
  WorkshopImageNormalizationPersistence,
} from './persistence';
import {
  WORKSHOP_ABANDONING_IMAGE_QUIESCENCE_MS,
  WORKSHOP_PRIVATE_IMAGE_ORPHAN_GRACE_MS,
} from './retention-policy';

export function createDrizzleWorkshopImageNormalizationPersistence():
WorkshopImageNormalizationPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    recordUploadCallback: recordDrizzleWorkshopImageUploadCallback,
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
        record.failedAt,
      );
      if (!intent) return failure('UPLOAD_INTENT_STATE_CONFLICT');
      if (!await lockNormalizationPermit(transaction, record.claim, record.failedAt)) {
        return failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      const [plannedObject] = await transaction
        .select({
          privateObjectId: workshopPrivateImageObjects.privateObjectId,
          ownerProfileId: workshopPrivateImageObjects.ownerProfileId,
          packageRecordId: workshopPrivateImageObjects.packageRecordId,
          environment: workshopPrivateImageObjects.environment,
          state: workshopPrivateImageObjects.state,
          referenceCount: workshopPrivateImageObjects.referenceCount,
          quotaReleasedAt: workshopPrivateImageObjects.quotaReleasedAt,
        })
        .from(workshopPrivateImageObjects)
        .where(eq(
          workshopPrivateImageObjects.privateObjectId,
          record.claim.privateObjectId,
        ))
        .for('update');
      if (
        plannedObject
        && (
          plannedObject.ownerProfileId !== record.claim.ownerProfileId
          || plannedObject.packageRecordId !== record.claim.packageRecordId
          || plannedObject.environment !== record.claim.environment
          || plannedObject.state !== 'planned'
          || plannedObject.referenceCount !== 0
          || plannedObject.quotaReleasedAt !== null
        )
      ) {
        return failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      const releasedNormalizationHeadroom = plannedObject
        ? 0
        : WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES;
      if (
        intent.reservedBytes < releasedNormalizationHeadroom
        || usage.privateBlobReservedBytes < releasedNormalizationHeadroom
      ) {
        return failure('PRIVATE_BLOB_QUOTA_EXCEEDED');
      }
      if (releasedNormalizationHeadroom > 0) {
        await transaction.update(workshopProfileUsage).set({
          privateBlobReservedBytes:
            usage.privateBlobReservedBytes - releasedNormalizationHeadroom,
          updatedAt: record.failedAt,
        }).where(eq(workshopProfileUsage.profileId, intent.ownerProfileId));
      }
      const [failed] = await transaction.update(workshopImageUploadIntents).set({
        state: 'failed',
        failureCode: record.failureCode,
        reservedBytes: intent.reservedBytes - releasedNormalizationHeadroom,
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
  } satisfies WorkshopImageNormalizationPersistence<WorkshopDatabaseTransaction>);
}
