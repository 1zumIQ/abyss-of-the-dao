import 'server-only';

import {
  WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES,
  workshopSourceImageMediaTypeSchema,
} from '@/modules/assets/domain';
import type { WorkshopDatabaseTransaction } from '@/platform/database/server/client';
import { scheduleAssetExpiryCleanup } from '@/modules/cleanup/server/outbox';
import {
  workshopImageUploadIntents,
  workshopProfileUsage,
} from '@/platform/database/schema';
import { and, eq } from 'drizzle-orm';

import {
  exactIntentReplay,
  failure,
  lockEditableDraftScope,
  lockUsage,
  mapIntent,
  recordDrizzleWorkshopImageUploadCallback,
  success,
} from './drizzle-persistence-primitives';
import type {
  UploadCallbackDescriptor,
  WorkshopImageUploadPersistence,
} from './persistence';
import { WORKSHOP_ABANDONING_IMAGE_QUIESCENCE_MS } from './retention-policy';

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

    recordUploadCallback: recordDrizzleWorkshopImageUploadCallback,
  } satisfies WorkshopImageUploadPersistence<WorkshopDatabaseTransaction>);
}
