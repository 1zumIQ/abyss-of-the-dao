import 'server-only';

import type { WorkshopDatabaseTransaction } from '@/platform/database/server/client';
import {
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
  asServerOwnedPathname,
  classifyPrivateImageGc,
  lockMaintenanceLedgers,
} from './drizzle-persistence-primitives';
import { expireDrizzleWorkshopImageUpload } from './drizzle-expiry-persistence';
import type {
  PrivateImageGcClaim,
  WorkshopImageMaintenancePersistence,
} from './persistence';

export function createDrizzleWorkshopImageMaintenancePersistence():
WorkshopImageMaintenancePersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    async expireUpload(transaction, record) {
      const result = await expireDrizzleWorkshopImageUpload(transaction, {
        ...record,
        cause: 'deadline',
      });
      switch (result.status) {
        case 'completed':
          return Object.freeze({
            status: 'completed' as const,
            gcOutboxId: result.gcOutboxId,
          });
        case 'not_due':
        case 'lease_held':
          return result;
        case 'not_found':
        case 'state_conflict':
          return Object.freeze({ status: 'terminal' as const });
      }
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
      const [sourceIntent] = await transaction
        .select()
        .from(workshopImageUploadIntents)
        .where(and(
          eq(
            workshopImageUploadIntents.uploadIntentId,
            preliminaryObject.sourceUploadIntentId,
          ),
          eq(workshopImageUploadIntents.environment, record.environment),
        ))
        .for('update');
      if (!sourceIntent) throw new Error('Workshop private image source intent is missing');
      const [object] = await transaction
        .select()
        .from(workshopPrivateImageObjects)
        .where(and(
          eq(workshopPrivateImageObjects.privateObjectId, record.privateObjectId),
          eq(workshopPrivateImageObjects.environment, record.environment),
        ))
        .for('update');
      if (!object) return Object.freeze({ status: 'terminal' as const });
      const eligibility = classifyPrivateImageGc(object, sourceIntent, record);
      if (eligibility.status !== 'due') return eligibility;

      if (object.state !== 'pending_delete') {
        return Object.freeze({ status: 'terminal' as const });
      }
      const deleteAttemptCount = object.deleteAttemptCount + 1;
      const [claimed] = await transaction.update(workshopPrivateImageObjects).set({
        pendingDeleteAt: object.pendingDeleteAt ?? record.now,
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
        isNull(workshopPrivateImageObjects.quotaReleasedAt),
      )).returning({ privateObjectId: workshopPrivateImageObjects.privateObjectId });
      if (!claimed) throw new Error('Workshop private image GC could not claim the due object');
      const cleanup: PrivateImageGcClaim = Object.freeze({
        privateObjectId: object.privateObjectId,
        leaseId: record.leaseId,
        pathname: asServerOwnedPathname(object.pathname),
        deleteAttemptCount,
      });
      return Object.freeze({ status: 'claimed' as const, cleanup });
    },

    async completePrivateImageGc(transaction, record) {
      const [preliminaryObject] = await transaction
        .select({
          packageRecordId: workshopPrivateImageObjects.packageRecordId,
          ownerProfileId: workshopPrivateImageObjects.ownerProfileId,
        })
        .from(workshopPrivateImageObjects)
        .where(eq(workshopPrivateImageObjects.privateObjectId, record.privateObjectId));
      if (!preliminaryObject) return null;
      const ledgers = await lockMaintenanceLedgers(
        transaction,
        preliminaryObject.packageRecordId === null ? [] : [preliminaryObject.packageRecordId],
        [preliminaryObject.ownerProfileId],
      );
      const [object] = await transaction
        .select()
        .from(workshopPrivateImageObjects)
        .where(and(
          eq(workshopPrivateImageObjects.privateObjectId, record.privateObjectId),
          eq(workshopPrivateImageObjects.state, 'pending_delete'),
          eq(workshopPrivateImageObjects.referenceCount, 0),
          eq(workshopPrivateImageObjects.deleteLeaseId, record.leaseId),
          isNull(workshopPrivateImageObjects.quotaReleasedAt),
        ))
        .for('update');
      if (!object || object.pendingDeleteAt === null) return null;
      const usage = ledgers.get(object.ownerProfileId);
      if (
        !usage
        || usage.unpublishedPrivateBlobBytes < object.byteLength
      ) {
        return null;
      }
      const [completed] = await transaction.update(workshopPrivateImageObjects).set({
        state: 'deleted',
        deletedAt: object.deletedAt ?? record.completedAt,
        deleteLeaseId: null,
        deleteLeaseAcquiredAt: null,
        deleteLeaseExpiresAt: null,
        deleteFailureCode: null,
        deleteNextAttemptAt: null,
        quotaReleasedAt: record.completedAt,
        updatedAt: record.completedAt,
      }).where(and(
        eq(workshopPrivateImageObjects.privateObjectId, record.privateObjectId),
        eq(workshopPrivateImageObjects.state, object.state),
        eq(workshopPrivateImageObjects.referenceCount, 0),
        eq(workshopPrivateImageObjects.deleteLeaseId, record.leaseId),
        isNull(workshopPrivateImageObjects.quotaReleasedAt),
      )).returning({ privateObjectId: workshopPrivateImageObjects.privateObjectId });
      if (!completed) return null;
      await transaction.update(workshopProfileUsage).set({
        unpublishedPrivateBlobBytes:
          usage.unpublishedPrivateBlobBytes - object.byteLength,
        updatedAt: record.completedAt,
      }).where(eq(workshopProfileUsage.profileId, object.ownerProfileId));
      return Object.freeze({ status: 'completed' as const });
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
          eq(workshopPrivateImageObjects.state, 'pending_delete'),
          eq(workshopPrivateImageObjects.referenceCount, 0),
          eq(workshopPrivateImageObjects.deleteLeaseId, record.leaseId),
          isNull(workshopPrivateImageObjects.quotaReleasedAt),
        ))
        .for('update');
      if (!object) return null;
      const [failed] = await transaction.update(workshopPrivateImageObjects).set({
        deleteLeaseId: null,
        deleteLeaseAcquiredAt: null,
        deleteLeaseExpiresAt: null,
        deleteFailureCode: record.failureCode,
        deleteNextAttemptAt: record.nextAttemptAt,
        updatedAt: record.failedAt,
      }).where(and(
        eq(workshopPrivateImageObjects.privateObjectId, record.privateObjectId),
        eq(workshopPrivateImageObjects.state, object.state),
        eq(workshopPrivateImageObjects.referenceCount, 0),
        eq(workshopPrivateImageObjects.deleteLeaseId, record.leaseId),
        isNull(workshopPrivateImageObjects.quotaReleasedAt),
      )).returning({ privateObjectId: workshopPrivateImageObjects.privateObjectId });
      return failed
        ? Object.freeze({ status: 'retryable' as const, retryAt: record.nextAttemptAt })
        : null;
    },
  } satisfies WorkshopImageMaintenancePersistence<WorkshopDatabaseTransaction>);
}
