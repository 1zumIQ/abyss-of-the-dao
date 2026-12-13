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
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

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
    cancelUpload(transaction, record: CancelImageUploadRecord) {
      return runPromise(Effect.gen(function* () {
        const [intent] = yield* awaitPort(transaction.select({
          draftId: workshopImageUploadIntents.draftId,
          packageRecordId: workshopImageUploadIntents.packageRecordId,
        })
          .from(workshopImageUploadIntents).where(and(
            eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
            eq(workshopImageUploadIntents.environment, record.environment),
            eq(workshopImageUploadIntents.resourceKind, 'image'),
          )));
        if (!intent?.draftId) return rejection('UPLOAD_INTENT_NOT_FOUND');
        const scope = yield* readAuthorizedDraftPackageScope(transaction, drafts, record.actor, intent.draftId);
        if (!scope) return rejection('UPLOAD_INTENT_NOT_FOUND');
        if (scope.packageRecordId !== intent.packageRecordId) return failure('UPLOAD_INTENT_NOT_FOUND');
        const result = yield* expireDrizzleWorkshopImageUpload(transaction, {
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
      }));
    },

    attachImage(transaction, record) {
      return runPromise(Effect.gen(function* () {
        const replay = yield* readAttachmentReplay(transaction, drafts, record);
        if (replay) return replay;

        const assetRecordId = record.operation.assetId.slice('asset_'.length);
        let gcOutboxId: string | null = null;
        /*
         * Discover the existing owner without a lock so the shared Draft primitive can acquire every
         * quota ledger in the global package -> usage order. The locked re-read below is authoritative;
         * any intervening reference change aborts instead of acquiring a late owner lock.
         */
        const [preliminaryOldReference] = yield* awaitPort(transaction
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
          .limit(1));
        const packageScope = yield* readAuthorizedDraftPackageScope(transaction, drafts, record.actor, record.draftId);
        if (!packageScope) return rejection('DRAFT_NOT_EDITABLE');
        const requiredPrivateUsageProfileIds = [
          ...(packageScope.packageType === 'dlc' ? [record.actor.profileId] : []),
          // The package owner's ledger is already locked by Editor; the old reference
          // owner is included here if it differs (for historical rows).
          ...(preliminaryOldReference ? [preliminaryOldReference.ownerProfileId] : []),
        ];
        const mutation = yield* awaitPort(draftUpdates.apply<Readonly<{ assetId: string }>>(transaction, {
          actor: record.actor,
          draftId: record.draftId,
          expectedRevision: record.expectedRevision,
          requiredPrivateUsageProfileIds,
        }, ({ transaction: readTransaction, lockedDraft }) => runPromise(Effect.gen(function* () {
          const resourceOwnerProfileId = effectivePrivateResourceOwner(record.actor, lockedDraft);
          const [intent] = yield* awaitPort(readTransaction
            .select()
            .from(workshopImageUploadIntents)
            .where(and(
              eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
              eq(workshopImageUploadIntents.resourceKind, 'image'),
              eq(workshopImageUploadIntents.ownerProfileId, resourceOwnerProfileId),
              eq(workshopImageUploadIntents.draftId, record.draftId),
              eq(workshopImageUploadIntents.environment, record.environment),
            ))
            .for('update'));
          if (!intent) return yield* Effect.fail(markExpectedRejection(new WorkshopImageError(
            'UPLOAD_INTENT_NOT_FOUND',
            'The requested normalized image upload does not exist',
          )));
          if (intent.packageRecordId !== lockedDraft.packageRecordId) return yield* Effect.fail(new WorkshopImageError(
            'UPLOAD_INTENT_NOT_FOUND',
            'The requested normalized image upload does not exist',
          ));
          if (intent.state !== 'ready') {
            const error = new WorkshopImageError(
              'UPLOAD_INTENT_STATE_CONFLICT',
              'The normalized image upload is not ready to attach',
            );
            if (intent.state === 'expired') markExpectedRejection(error);
            return yield* Effect.fail(error);
          }
          if (intent.uploadDeadlineAt <= record.attachedAt) {
            return yield* Effect.fail(markExpectedRejection(new WorkshopImageError(
              'UPLOAD_INTENT_EXPIRED',
              'The normalized image upload has expired before attachment',
            )));
          }
          const [object] = yield* awaitPort(readTransaction
            .select()
            .from(workshopPrivateImageObjects)
            .where(and(
              eq(workshopPrivateImageObjects.privateObjectId, intent.privateObjectId),
              eq(workshopPrivateImageObjects.sourceUploadIntentId, intent.uploadIntentId),
              eq(workshopPrivateImageObjects.ownerProfileId, intent.ownerProfileId),
              eq(workshopPrivateImageObjects.packageRecordId, lockedDraft.packageRecordId),
              eq(workshopPrivateImageObjects.environment, record.environment),
            ))
            .for('update'));
          if (
            !object
            || object.state !== 'active'
            || object.referenceCount !== 0
            || object.quotaReleasedAt !== null
            || intent.quotaReleasedAt === null
          ) {
            return yield* Effect.fail(new WorkshopImageError(
              'PRIVATE_IMAGE_NOT_AVAILABLE',
              'The normalized private image is not referenceable',
            ));
          }

          const currentAsset = lockedDraft.draft.assets[record.operation.assetId];
          if (record.operation.kind === 'replace' && !currentAsset) {
            return yield* Effect.fail(markExpectedRejection(new WorkshopImageError('ASSET_NOT_FOUND', 'The Workshop asset does not exist')));
          }
          const createOperation = record.operation.kind === 'create'
            ? record.operation
            : null;
          if (createOperation && Object.values(lockedDraft.draft.assets).some(
            (asset) => asset.path === createOperation.path,
          )) {
            return yield* Effect.fail(new WorkshopImageError(
              'ASSET_PATH_CONFLICT',
              'The Workshop asset path is already in use',
            ));
          }
          if (object.normalizerVersion !== WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION) {
            return yield* Effect.fail(new WorkshopImageError(
              'PRIVATE_IMAGE_NOT_AVAILABLE',
              'The normalized image does not use the current Workshop profile',
            ));
          }

          const [oldReference] = yield* awaitPort(readTransaction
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
            .for('update', { of: workshopDraftPrivateImageReferences }));
          if (!hasSameReferenceOwner(preliminaryOldReference, oldReference)) {
            return yield* Effect.fail(new WorkshopImageError(
              'PRIVATE_IMAGE_NOT_AVAILABLE',
              'The private image reference owner changed during attachment',
            ));
          }
          if (
            currentAsset?.source.kind === 'draft_private'
            && oldReference?.privateObjectId !== currentAsset.source.privateObjectId
          ) {
            return yield* Effect.fail(new WorkshopImageError(
              'PRIVATE_IMAGE_NOT_AVAILABLE',
              'The Draft private image projection is inconsistent',
            ));
          }
          if (currentAsset?.source.kind !== 'draft_private' && oldReference) {
            return yield* Effect.fail(new WorkshopImageError(
              'PRIVATE_IMAGE_NOT_AVAILABLE',
              'The Draft inherited image has an unexpected private reference',
            ));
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
            return yield* Effect.fail(new WorkshopImageError(
              'PRIVATE_IMAGE_NOT_AVAILABLE',
              'A private image owner changed after quota ledgers were locked',
            ));
          }
          if (
            lockedDraft.packageType === 'mod'
            && referenceOwnerProfileIds.some((profileId) => profileId !== resourceOwnerProfileId)
          ) {
            return yield* Effect.fail(new WorkshopImageError(
              'PRIVATE_IMAGE_NOT_AVAILABLE',
              'The MOD private image owner does not match its package owner',
            ));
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
            afterWrite({ transaction: writeTransaction, savedDraft }) {
              return runPromise(Effect.gen(function* () {
                if (oldReference) {
                  yield* awaitPort(writeTransaction.delete(workshopDraftPrivateImageReferences).where(and(
                    eq(workshopDraftPrivateImageReferences.draftId, record.draftId),
                    eq(workshopDraftPrivateImageReferences.assetId, assetRecordId),
                  )));
                }
                yield* awaitPort(writeTransaction.insert(workshopDraftPrivateImageReferences).values({
                  draftId: record.draftId,
                  assetId: assetRecordId,
                  privateObjectId: object.privateObjectId,
                  packageRecordId: lockedDraft.packageRecordId,
                  createdAt: record.attachedAt,
                }));
                if (oldReference) {
                  // The reference trigger already updated the replaced object; the
                  // conditional transition hands it to GC only once nothing holds it.
                  const pendingDelete = yield* transitionDisposablePrivateImageToPendingDelete(
                    writeTransaction,
                    oldReference.privateObjectId,
                    record.attachedAt,
                  );
                  if (pendingDelete) {
                    const gcHandoff = yield* awaitPort(scheduleAssetGcCleanup(writeTransaction, {
                      outboxId: record.gcOutboxId,
                      privateObjectId: pendingDelete.privateObjectId,
                      availableAt: pendingDelete.pendingDeleteAt,
                    }));
                    gcOutboxId = gcHandoff.created ? gcHandoff.outboxId : null;
                  }
                }
                const [attached] = yield* awaitPort(writeTransaction.update(workshopImageUploadIntents).set({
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
                )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId }));
                if (!attached) return yield* Effect.fail(markExpectedRejection(new WorkshopImageError(
                  'UPLOAD_INTENT_EXPIRED',
                  'The normalized image upload expired before the attachment committed',
                )));

              }));
            },
          };
        }))));
        if (!mutation.ok) {
          const committedReplay = yield* readAttachmentReplay(transaction, drafts, record);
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
      }));
    },
  } satisfies WorkshopImageAttachmentPersistence<WorkshopDatabaseTransaction>);
}
