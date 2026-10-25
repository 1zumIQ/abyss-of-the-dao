import 'server-only';

import {
  WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES,
} from '@daoyuan/domain/assets';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { scheduleAssetExpiryCleanup } from '@daoyuan/database/workshop/cleanup-outbox';
import {
  workshopImageUploadIntents,
  workshopProfileUsage,
} from '@daoyuan/database/workshop/schema';
import { and, eq } from 'drizzle-orm';

import {
  exactIntentReplay,
  failure,
  lockEditableDraftScope,
  lockUsage,
  mapIntent,
  success,
} from './drizzle-persistence-primitives';
import type { WorkshopImageUploadPersistence } from './persistence';

export function createDrizzleWorkshopImageUploadPersistence():
WorkshopImageUploadPersistence<WorkshopDatabaseTransaction> {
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
          && existing.uploadDeadlineAt > record.createdAt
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
      }).where(eq(workshopProfileUsage.profileId, record.actor.profileId));
      const expiryHandoff = await scheduleAssetExpiryCleanup(transaction, {
        outboxId: record.expiryOutboxId,
        uploadIntentId: record.uploadIntentId,
        availableAt: record.uploadDeadlineAt,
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
        declaredByteLength: record.declaredByteLength,
        declaredMediaType: record.declaredMediaType,
        reservedBytes: record.reservedBytes,
        uploadDeadlineAt: record.uploadDeadlineAt,
      });
      return success(Object.freeze({
        intent,
        expiryOutboxId: expiryHandoff.outboxId,
      }));
    },
  } satisfies WorkshopImageUploadPersistence<WorkshopDatabaseTransaction>);
}
