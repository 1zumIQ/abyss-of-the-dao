import 'server-only';

import {
  WORKSHOP_IMAGE_NORMALIZER_VERSION,
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WorkshopImageError,
} from '@/modules/assets/domain';
import type { WorkshopDatabaseTransaction } from '@/platform/database/server/client';
import { scheduleAssetGcCleanup } from '@/modules/cleanup/server/outbox';
import {
  workshopDraftPrivateImageReferences,
  workshopImageUploadIntents,
  workshopPrivateImageObjects,
  workshopProfileUsage,
} from '@/platform/database/schema';
import { and, eq, inArray } from 'drizzle-orm';

import type { WorkshopImageDraftUpdatePort } from './draft-update-port';
import {
  failure,
  hasSameReferenceOwner,
  lockMaintenanceLedgers,
  mapAuthoringFailure,
  readAttachmentReplay,
  success,
} from './drizzle-persistence-primitives';
import type {
  CancelImageUploadRecord,
  WorkshopImageAttachmentPersistence,
} from './persistence';
import {
  WORKSHOP_ABANDONING_IMAGE_QUIESCENCE_MS,
  WORKSHOP_PRIVATE_IMAGE_ORPHAN_GRACE_MS,
} from './retention-policy';

export function createDrizzleWorkshopImageAttachmentPersistence(
  draftUpdates: WorkshopImageDraftUpdatePort,
): WorkshopImageAttachmentPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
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
        if (object.normalizerVersion !== WORKSHOP_IMAGE_NORMALIZER_VERSION) {
          throw new WorkshopImageError(
            'PRIVATE_IMAGE_NOT_AVAILABLE',
            'The normalized image does not use the current Workshop profile',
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
        const proposedDraft = {
          ...lockedDraft.draft,
          assets: {
            ...lockedDraft.draft.assets,
            [record.operation.assetId]: {
              label: record.operation.kind === 'create'
                ? record.operation.label
                : currentAsset!.label,
              path: record.operation.kind === 'create'
                ? record.operation.path
                : currentAsset!.path,
              blobId: object.blobId,
              source: {
                kind: 'draft_private' as const,
                privateObjectId: object.privateObjectId,
                blobId: object.blobId,
              },
            },
          },
        };
        return {
          draft: proposedDraft,
          changedSlices: [{ kind: 'assets', itemKey: '' }],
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
  } satisfies WorkshopImageAttachmentPersistence<WorkshopDatabaseTransaction>);
}
