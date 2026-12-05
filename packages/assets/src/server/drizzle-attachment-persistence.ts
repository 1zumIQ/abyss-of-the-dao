import 'server-only';

import { markExpectedRejection } from '@daoyuan/monitoring/expected-rejection';
import { WorkshopImageError } from '@daoyuan/domain/assets';
import { WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION } from '@daoyuan/domain/dymod/contracts';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { scheduleAssetGcCleanup } from '@daoyuan/database/workshop/cleanup-outbox';
import {
  workshopDraftPrivateImageReferences,
  workshopImageUploadIntents,
  workshopPrivateImageObjects,
} from '@daoyuan/database/workshop/schema';
import { and, eq, sql } from 'drizzle-orm';

import type { WorkshopAssetDraftPort } from './draft-port';
import type { WorkshopImageDraftUpdatePort } from './draft-update-port';
import { expireDrizzleWorkshopImageUpload } from './drizzle-expiry-persistence';
import { transitionDisposablePrivateImageToPendingDelete } from './private-image-gc-transition';
import {
  failure,
  rejection,
  effectivePrivateResourceOwner,
  hasSameReferenceOwner,
  readAuthorizedDraftPackageScope,
  mapAuthoringFailure,
  readAttachmentReplay,
  success,
} from './drizzle-persistence-primitives';
import type {
  CancelImageUploadRecord,
  WorkshopImageAttachmentPersistence,
} from './persistence';

export function createDrizzleWorkshopImageAttachmentPersistence(
  drafts: WorkshopAssetDraftPort,
  draftUpdates: WorkshopImageDraftUpdatePort,
): WorkshopImageAttachmentPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    async cancelUpload(transaction, record: CancelImageUploadRecord) {
      const [intent] = await transaction.select({
        draftId: workshopImageUploadIntents.draftId,
        packageRecordId: workshopImageUploadIntents.packageRecordId,
      })
        .from(workshopImageUploadIntents).where(and(
          eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
          eq(workshopImageUploadIntents.environment, record.environment),
          eq(workshopImageUploadIntents.resourceKind, 'image'),
        ));
      if (!intent?.draftId) return rejection('UPLOAD_INTENT_NOT_FOUND');
      const scope = await readAuthorizedDraftPackageScope(transaction, drafts, record.actor, intent.draftId);
      if (!scope) return rejection('UPLOAD_INTENT_NOT_FOUND');
      if (scope.packageRecordId !== intent.packageRecordId) return failure('UPLOAD_INTENT_NOT_FOUND');
      const result = await expireDrizzleWorkshopImageUpload(transaction, {
        environment: record.environment,
        uploadIntentId: record.uploadIntentId,
        now: record.cancelledAt,
        gcOutboxId: record.gcOutboxId,
        cause: 'cancel',
        ownerProfileId: effectivePrivateResourceOwner(record.actor, scope),
      });
      if (result.status === 'not_found') return rejection('UPLOAD_INTENT_NOT_FOUND');
      if (result.status !== 'completed') return failure('UPLOAD_INTENT_STATE_CONFLICT');
      return success(Object.freeze({
        uploadIntentId: result.uploadIntentId,
        gcOutboxId: result.gcOutboxId,
      }));
    },

    async attachImage(transaction, record) {
      const replay = await readAttachmentReplay(transaction, drafts, record);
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
      const packageScope = await readAuthorizedDraftPackageScope(transaction, drafts, record.actor, record.draftId);
      if (!packageScope) return rejection('DRAFT_NOT_EDITABLE');
      const requiredPrivateUsageProfileIds = [
        ...(packageScope.packageType === 'dlc' ? [record.actor.profileId] : []),
        // The package owner's ledger is already locked by Editor; the old reference
        // owner is included here if it differs (for historical rows).
        ...(preliminaryOldReference ? [preliminaryOldReference.ownerProfileId] : []),
      ];
      const mutation = await draftUpdates.apply(transaction, {
        actor: record.actor,
        draftId: record.draftId,
        expectedRevision: record.expectedRevision,
        requiredPrivateUsageProfileIds,
      }, async ({ transaction: readTransaction, lockedDraft }) => {
        const resourceOwnerProfileId = effectivePrivateResourceOwner(record.actor, lockedDraft);
        const [intent] = await readTransaction
          .select()
          .from(workshopImageUploadIntents)
          .where(and(
            eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
            eq(workshopImageUploadIntents.resourceKind, 'image'),
            eq(workshopImageUploadIntents.ownerProfileId, resourceOwnerProfileId),
            eq(workshopImageUploadIntents.draftId, record.draftId),
            eq(workshopImageUploadIntents.environment, record.environment),
          ))
          .for('update');
        if (!intent) throw markExpectedRejection(new WorkshopImageError(
          'UPLOAD_INTENT_NOT_FOUND',
          'The requested normalized image upload does not exist',
        ));
        if (intent.packageRecordId !== lockedDraft.packageRecordId) throw new WorkshopImageError(
          'UPLOAD_INTENT_NOT_FOUND',
          'The requested normalized image upload does not exist',
        );
        if (intent.state !== 'ready') {
          const error = new WorkshopImageError(
            'UPLOAD_INTENT_STATE_CONFLICT',
            'The normalized image upload is not ready to attach',
          );
          if (intent.state === 'expired') markExpectedRejection(error);
          throw error;
        }
        if (intent.uploadDeadlineAt <= record.attachedAt) {
          throw markExpectedRejection(new WorkshopImageError(
            'UPLOAD_INTENT_EXPIRED',
            'The normalized image upload has expired before attachment',
          ));
        }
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
        if (
          !object
          || object.state !== 'active'
          || object.referenceCount !== 0
          || object.quotaReleasedAt !== null
          || intent.quotaReleasedAt === null
        ) {
          throw new WorkshopImageError(
            'PRIVATE_IMAGE_NOT_AVAILABLE',
            'The normalized private image is not referenceable',
          );
        }

        const currentAsset = lockedDraft.draft.assets[record.operation.assetId];
        if (record.operation.kind === 'replace' && !currentAsset) {
          throw markExpectedRejection(new WorkshopImageError('ASSET_NOT_FOUND', 'The Workshop asset does not exist'));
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
        if (object.normalizerVersion !== WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION) {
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
        const prelockedOwnerProfileIds = new Set([
          ...requiredPrivateUsageProfileIds,
          ...(lockedDraft.ownerProfileId === null ? [] : [lockedDraft.ownerProfileId]),
        ]);
        if (referenceOwnerProfileIds.some((profileId) => !prelockedOwnerProfileIds.has(profileId))) {
          throw new WorkshopImageError(
            'PRIVATE_IMAGE_NOT_AVAILABLE',
            'A private image owner changed after quota ledgers were locked',
          );
        }
        if (
          lockedDraft.packageType === 'mod'
          && referenceOwnerProfileIds.some((profileId) => profileId !== resourceOwnerProfileId)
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
                const pendingDelete = await transitionDisposablePrivateImageToPendingDelete(
                  writeTransaction,
                  oldReference.privateObjectId,
                  record.attachedAt,
                );
                if (!pendingDelete) {
                  throw new Error('Replaced Workshop private image could not enter GC');
                }
                const gcHandoff = await scheduleAssetGcCleanup(writeTransaction, {
                  outboxId: record.gcOutboxId,
                  privateObjectId: pendingDelete.privateObjectId,
                  availableAt: pendingDelete.pendingDeleteAt,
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
              sql`${workshopImageUploadIntents.uploadDeadlineAt} > clock_timestamp()`,
            )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
            if (!attached) throw markExpectedRejection(new WorkshopImageError(
              'UPLOAD_INTENT_EXPIRED',
              'The normalized image upload expired before the attachment committed',
            ));

          },
        };
      });
      if (!mutation.ok) {
        const committedReplay = await readAttachmentReplay(transaction, drafts, record);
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
