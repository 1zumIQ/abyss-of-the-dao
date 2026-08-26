import 'server-only';

import { WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES } from '@/modules/assets/domain';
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
  gt,
  gte,
  inArray,
  isNull,
  lte,
  or,
} from 'drizzle-orm';

import {
  asServerOwnedPathname,
  classifyExpiredUpload,
  classifyPrivateImageGc,
  lockMaintenanceLedgers,
  updateLockedUsage,
  uploadCleanupDueAt,
} from './drizzle-persistence-primitives';
import type {
  ExpiredUploadCleanup,
  PrivateImageGcClaim,
  WorkshopImageMaintenancePersistence,
} from './persistence';
import {
  WORKSHOP_ABANDONING_IMAGE_QUIESCENCE_MS,
  WORKSHOP_LATE_WRITE_RECONCILIATION_MS,
} from './retention-policy';

export function createDrizzleWorkshopImageMaintenancePersistence():
WorkshopImageMaintenancePersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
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
          reconciledAt: workshopPrivateImageObjects.reconciledAt,
        })
        .from(workshopPrivateImageObjects)
        .where(eq(workshopPrivateImageObjects.privateObjectId, record.privateObjectId));
      if (!preliminaryObject) return null;
      const reconcilesFailedNormalization = preliminaryObject.reconciledAt === null
        && (
          preliminaryObject.state === 'abandoning'
          || preliminaryObject.state === 'abandoned'
        );
      const ledgers = await lockMaintenanceLedgers(
        transaction,
        preliminaryObject.packageRecordId === null ? [] : [preliminaryObject.packageRecordId],
        reconcilesFailedNormalization ? [preliminaryObject.ownerProfileId] : [],
      );
      const [intent] = reconcilesFailedNormalization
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
      const releasedReservationBytes = reconciliationComplete && intent !== undefined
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
  } satisfies WorkshopImageMaintenancePersistence<WorkshopDatabaseTransaction>);
}
