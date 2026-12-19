import 'server-only';

import { lockWorkshopActorWithProfile } from '@daoyuan/workshop-governance/identity/server/actor-profile-lock';
import { requireWorkshopCapability } from '@daoyuan/workshop-governance/identity/domain';
import { markExpectedRejection } from '@daoyuan/monitoring/expected-rejection';
import {
  WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES,
  WorkshopImageError,
} from '@daoyuan/domain/assets';
import {
  WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
} from '@daoyuan/domain/entry-content/resource';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  WORKSHOP_STORED_ENTRY_RESOURCE_KINDS,
  workshopImageUploadIntents,
  workshopPrivateImageObjects,
  workshopProfileUsage,
} from '@daoyuan/database/workshop/schema';
import { scheduleAssetGcCleanup } from '@daoyuan/database/workshop/cleanup-outbox';
import { and, eq, inArray } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import type { WorkshopAssetDraftPort } from './draft-port';
import {
  ENTRY_RESOURCE_KIND,
  entryKindOfStored,
  insertPlannedEntryContentObject,
  lockLiveEntryContentObject,
} from './drizzle-entry-content-primitives';
import { expireDrizzleWorkshopImageUpload } from './drizzle-expiry-persistence';
import {
  activatePlannedObject,
  failure,
  rejection,
  effectivePrivateResourceOwner,
  lockClaimIntent,
  lockClaimLineage,
  lockClaimLineageAndUsage,
  lockEditableDraftScope,
  locateUploadIntent,
  lockReservedUpload,
  readAuthorizedDraftPackageScope,
  lockMaintenanceLedgers,
  lockNormalizationSettlementIntent,
  markIntentFailed,
  markIntentReady,
  lockUploadScope,
  reserveLockedUploadIntent,
  reserveUploadIntent,
  schedulePlannedObjectDeletion,
  success,
  transferIntentReservation,
} from './drizzle-persistence-primitives';
import type {
  BeginEntryContentUploadRecord,
  EntryContentClaim,
  WorkshopEntryContentPersistence,
} from './persistence';

/**
 * Locks the owner's reserved JSON intent under its editable Draft. Neither
 * caller changes the usage ledger, so its row stays unlocked.
 */
const lockReservedIntent = Effect.fn('assets.lock-reserved-intent')(function* (
  transaction: WorkshopDatabaseTransaction,
  drafts: WorkshopAssetDraftPort,
  record: Parameters<WorkshopEntryContentPersistence<WorkshopDatabaseTransaction>['claimContent']>[1]
    | Parameters<WorkshopEntryContentPersistence<WorkshopDatabaseTransaction>['authorizeContent']>[1],
  at: Date,
) {
  // Authorization reads whichever entry kind the intent was begun as.
  const kindFilter = 'resourceKind' in record
    ? eq(workshopImageUploadIntents.resourceKind, ENTRY_RESOURCE_KIND[record.resourceKind])
    : inArray(workshopImageUploadIntents.resourceKind, WORKSHOP_STORED_ENTRY_RESOURCE_KINDS);
  const preliminary = yield* locateUploadIntent(transaction, record, kindFilter);
  if (!preliminary) return rejection('UPLOAD_INTENT_NOT_FOUND');
  if (preliminary.draftId === null) return rejection('DRAFT_NOT_EDITABLE');
  const scope = yield* lockEditableDraftScope(transaction, drafts, record.actor, preliminary.draftId);
  if (!scope || scope.packageRecordId !== preliminary.packageRecordId) {
    return failure('DRAFT_NOT_EDITABLE');
  }
  const locked = yield* lockReservedUpload(transaction, record, scope, preliminary.draftId, at);
  if (!locked.ok) return locked;
  return success(Object.freeze({
    intent: locked.value,
    packageRecordId: scope.packageRecordId,
    draftId: preliminary.draftId,
  }));
});

function reservationInput(record: BeginEntryContentUploadRecord) {
  return {
    ...record,
    resourceKind: ENTRY_RESOURCE_KIND[record.resourceKind],
    declaredMediaType: WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
    reservedBytes: record.declaredByteLength,
  };
}

const claimReservedContent = Effect.fn('assets.claim-reserved-content')(function* (
  transaction: WorkshopDatabaseTransaction,
  claim: EntryContentClaim,
  claimedAt: Date,
) {
  const [claimed] = yield* awaitPort(transaction.update(workshopImageUploadIntents).set({
    state: 'processing',
    updatedAt: claimedAt,
  }).where(and(
    eq(workshopImageUploadIntents.uploadIntentId, claim.uploadIntentId),
    eq(workshopImageUploadIntents.state, 'reserved'),
  )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId }));
  if (!claimed) return yield* Effect.fail(new Error('Workshop entry-content claim lost its intent lock'));
  return Object.freeze(claim);
});

/**
 * Regex/script resource persistence on the image upload lifecycle tables.
 * JSON preparation reserves only the declared bytes and does not count
 * against image normalization capacity. Equal canonical bytes of one package share a single
 * object, which can back multiple entries.
 */
export function createDrizzleWorkshopEntryContentPersistence(
  drafts: WorkshopAssetDraftPort,
): WorkshopEntryContentPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    claimPatch(transaction, record) {
      return runPromise(Effect.gen(function* () {
        // The external original was read after preflight. Authorize this write under the Profile lock.
        const locked = yield* lockWorkshopActorWithProfile(transaction, record.actor, null);
        if (!locked) return rejection('DRAFT_NOT_EDITABLE');
        const { actor } = locked;
        requireWorkshopCapability(actor, 'edit_owned_mod');
        const input = reservationInput({ ...record, actor });
        const upload = yield* lockUploadScope(transaction, drafts, input);
        if (!upload) return rejection('DRAFT_NOT_EDITABLE');
        const { packageRecordId } = upload.scope;
        const existing = yield* lockLiveEntryContentObject(transaction, { ...record, packageRecordId });
        if (existing) return existing.state === 'active' ? success(null) : failure('PRIVATE_RESOURCE_BUSY');

        const reserved = yield* reserveLockedUploadIntent(transaction, input, upload);
        if (!reserved.ok) return reserved;
        const { draftId, environment, resourceKind, declaredByteLength, createdAt } = record;
        const claim = yield* claimReservedContent(transaction, {
          ...reserved.value.row, packageRecordId, draftId, environment, resourceKind, declaredByteLength,
        }, createdAt);
        return success({ claim, expiryOutboxId: reserved.value.expiryOutboxId });
      }));
    },

    beginUpload(transaction, record) {
      return runPromise(Effect.gen(function* () {
        const reserved = yield* reserveUploadIntent(transaction, drafts, reservationInput(record));
        if (!reserved.ok) return reserved;
        return success(Object.freeze({
          uploadIntentId: reserved.value.row.uploadIntentId,
          uploadDeadlineAt: reserved.value.row.uploadDeadlineAt,
          expiryOutboxId: reserved.value.expiryOutboxId,
        }));
      }));
    },

    authorizeContent(transaction, record) {
      return runPromise(Effect.gen(function* () {
        const locked = yield* lockReservedIntent(transaction, drafts, record, record.authorizedAt);
        if (!locked.ok) return locked;
        return success(Object.freeze({
          uploadIntentId: locked.value.intent.uploadIntentId,
          resourceKind: entryKindOfStored(locked.value.intent.resourceKind),
          declaredByteLength: locked.value.intent.declaredByteLength,
          uploadDeadlineAt: locked.value.intent.uploadDeadlineAt,
        }));
      }));
    },

    rejectContent(transaction, record) {
      return runPromise(Effect.gen(function* () {
        const preliminary = yield* locateUploadIntent(transaction, record,
          inArray(workshopImageUploadIntents.resourceKind, WORKSHOP_STORED_ENTRY_RESOURCE_KINDS));
        if (!preliminary?.draftId) return rejection('UPLOAD_INTENT_NOT_FOUND');
        const scope = yield* readAuthorizedDraftPackageScope(transaction, drafts, record.actor, preliminary.draftId);
        if (!scope) return rejection('UPLOAD_INTENT_NOT_FOUND');
        if (scope.packageRecordId !== preliminary.packageRecordId) return failure('UPLOAD_INTENT_NOT_FOUND');
        const result = yield* expireDrizzleWorkshopImageUpload(transaction, {
          environment: record.environment,
          uploadIntentId: record.uploadIntentId,
          now: record.rejectedAt,
          gcOutboxId: record.gcOutboxId,
          cause: 'cancel',
          ownerProfileId: effectivePrivateResourceOwner(record.actor, scope),
          expectedStates: ['reserved'],
        });
        if (result.status === 'not_found') return rejection('UPLOAD_INTENT_NOT_FOUND');
        if (result.status !== 'completed') return failure('UPLOAD_INTENT_STATE_CONFLICT');
        return success(null);
      }));
    },

    claimContent(transaction, record) {
      return runPromise(Effect.gen(function* () {
        const locked = yield* lockReservedIntent(transaction, drafts, record, record.claimedAt);
        if (!locked.ok) return locked;
        const { intent } = locked.value;
        if (intent.declaredByteLength !== record.receivedByteLength) {
          return failure('UPLOAD_DECLARED_SIZE_MISMATCH');
        }
        return success(yield* claimReservedContent(transaction, {
          uploadIntentId: intent.uploadIntentId,
          ownerProfileId: intent.ownerProfileId,
          packageRecordId: locked.value.packageRecordId,
          draftId: locked.value.draftId,
          privateObjectId: intent.privateObjectId,
          environment: intent.environment,
          resourceKind: record.resourceKind,
          declaredByteLength: intent.declaredByteLength,
          uploadDeadlineAt: intent.uploadDeadlineAt,
        }, record.claimedAt));
      }));
    },

    resolveContent(transaction, record) {
      return runPromise(Effect.gen(function* () {
        const { claim, prepared } = record;
        const usage = yield* lockClaimLineageAndUsage(transaction, drafts, claim);
        if (!usage) return failure('UPLOAD_INTENT_STATE_CONFLICT');
        const intent = yield* lockClaimIntent(transaction, claim, record.resolvedAt);
        if (!intent) return failure('UPLOAD_INTENT_STATE_CONFLICT');
        if (
          intent.reservedBytes !== claim.declaredByteLength
          || intent.quotaReleasedAt !== null
          || usage.privateBlobReservedBytes < intent.reservedBytes
        ) {
          return failure('UPLOAD_INTENT_STATE_CONFLICT');
        }
        const existing = yield* lockLiveEntryContentObject(transaction, {
          environment: claim.environment,
          packageRecordId: claim.packageRecordId,
          resourceKind: claim.resourceKind,
          sha256: prepared.sha256,
        });
        const nextReserved = usage.privateBlobReservedBytes - intent.reservedBytes;

        if (existing) {
          if (existing.state === 'pending_delete' && existing.pendingDeleteAt !== null) {
            const handoff = yield* awaitPort(scheduleAssetGcCleanup(transaction, {
              outboxId: record.gcOutboxId,
              privateObjectId: existing.privateObjectId,
              availableAt: existing.pendingDeleteAt,
            }));
            return success(Object.freeze({ kind: 'deleting' as const, gcOutboxId: handoff.outboxId }));
          }
          // A plan owns the object; attaching now could race it.
          if (existing.state !== 'active' || existing.quotaReleasedAt !== null) {
            return failure('PRIVATE_RESOURCE_BUSY');
          }
          yield* awaitPort(transaction.update(workshopProfileUsage).set({
            privateBlobReservedBytes: nextReserved,
            updatedAt: record.resolvedAt,
          }).where(eq(workshopProfileUsage.profileId, claim.ownerProfileId)));
          if (!(yield* markIntentReady(transaction, claim, record.resolvedAt, {
            resolvedPrivateObjectId: existing.privateObjectId,
            releaseReservation: true,
          }))) {
            // Throwing rolls back the ledger release above, so the intent keeps
            // its reservation for failure settlement to release exactly once.
            return yield* Effect.fail(markExpectedRejection(new WorkshopImageError(
              'UPLOAD_INTENT_EXPIRED',
              'The entry-content upload expired before reuse committed',
            )));
          }
          return success(Object.freeze({ kind: 'reused' as const, privateObjectId: existing.privateObjectId }));
        }

        const nextPrivate = usage.unpublishedPrivateBlobBytes + prepared.byteLength;
        if (nextPrivate + nextReserved > WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES) {
          return failure('PRIVATE_BLOB_QUOTA_EXCEEDED');
        }
        yield* insertPlannedEntryContentObject(transaction, {
          privateObjectId: claim.privateObjectId,
          uploadIntentId: claim.uploadIntentId,
          ownerProfileId: claim.ownerProfileId,
          packageRecordId: claim.packageRecordId,
          environment: claim.environment,
          resourceKind: claim.resourceKind,
          pathname: record.pathname,
          blobId: prepared.blobId,
          sha256: prepared.sha256,
          byteLength: prepared.byteLength,
          contentVersion: prepared.contentVersion,
          plannedAt: record.resolvedAt,
        });
        yield* awaitPort(transaction.update(workshopProfileUsage).set({
          privateBlobReservedBytes: nextReserved,
          unpublishedPrivateBlobBytes: nextPrivate,
          updatedAt: record.resolvedAt,
        }).where(eq(workshopProfileUsage.profileId, claim.ownerProfileId)));
        if (!(yield* transferIntentReservation(transaction, claim, record.resolvedAt))) {
          return yield* Effect.fail(new Error('Workshop entry-content plan lost its reservation transfer'));
        }
        return success(Object.freeze({
          kind: 'planned' as const,
          privateObjectId: claim.privateObjectId,
          pathname: record.pathname,
        }));
      }));
    },

    finalizeContent(transaction, record) {
      return runPromise(Effect.gen(function* () {
        const { claim } = record;
        if (!(yield* lockClaimLineage(transaction, drafts, claim))) return failure('UPLOAD_INTENT_STATE_CONFLICT');
        const intent = yield* lockClaimIntent(transaction, claim, record.completedAt);
        if (!intent) return rejection('UPLOAD_INTENT_EXPIRED');
        const [object] = yield* awaitPort(transaction
          .select()
          .from(workshopPrivateImageObjects)
          .where(and(
            eq(workshopPrivateImageObjects.privateObjectId, claim.privateObjectId),
            eq(workshopPrivateImageObjects.sourceUploadIntentId, claim.uploadIntentId),
            eq(workshopPrivateImageObjects.packageRecordId, claim.packageRecordId),
          ))
          .for('update'));
        if (!object || object.state !== 'planned' || intent.reservedBytes !== 0 || intent.quotaReleasedAt === null) {
          return failure('UPLOAD_INTENT_STATE_CONFLICT');
        }
        if (!(yield* activatePlannedObject(transaction, {
          privateObjectId: object.privateObjectId,
          sourceUploadIntentId: claim.uploadIntentId,
          packageRecordId: claim.packageRecordId,
          blobUrl: record.blobUrl,
          etag: record.etag,
          activatedAt: record.completedAt,
        }))) {
          return failure('UPLOAD_INTENT_STATE_CONFLICT');
        }
        if (!(yield* markIntentReady(transaction, claim, record.completedAt, {
          resolvedPrivateObjectId: object.privateObjectId,
        }))) {
          return yield* Effect.fail(markExpectedRejection(new WorkshopImageError(
            'UPLOAD_INTENT_EXPIRED',
            'The entry-content upload expired before finalization committed',
          )));
        }
        return success(null);
      }));
    },

    failContent(transaction, record) {
      return runPromise(Effect.gen(function* () {
        const { claim } = record;
        const ledgers = yield* lockMaintenanceLedgers(transaction, [claim.packageRecordId], [claim.ownerProfileId]);
        const usage = ledgers.get(claim.ownerProfileId);
        if (!usage) return failure('UPLOAD_INTENT_STATE_CONFLICT');
        const intent = yield* lockNormalizationSettlementIntent(transaction, claim);
        if (!intent) return failure('UPLOAD_INTENT_STATE_CONFLICT');
        const [plannedObject] = yield* awaitPort(transaction
          .select({
            privateObjectId: workshopPrivateImageObjects.privateObjectId,
            sourceUploadIntentId: workshopPrivateImageObjects.sourceUploadIntentId,
            state: workshopPrivateImageObjects.state,
            referenceCount: workshopPrivateImageObjects.referenceCount,
          })
          .from(workshopPrivateImageObjects)
          .where(eq(workshopPrivateImageObjects.privateObjectId, claim.privateObjectId))
          .for('update'));
        if (
          plannedObject
          && (
            plannedObject.sourceUploadIntentId !== claim.uploadIntentId
            || plannedObject.state !== 'planned'
            || plannedObject.referenceCount !== 0
            || intent.reservedBytes !== 0
          )
        ) {
          return failure('UPLOAD_INTENT_STATE_CONFLICT');
        }
        if (usage.privateBlobReservedBytes < intent.reservedBytes) {
          return failure('UPLOAD_INTENT_STATE_CONFLICT');
        }
        if (intent.reservedBytes > 0) {
          yield* awaitPort(transaction.update(workshopProfileUsage).set({
            privateBlobReservedBytes: usage.privateBlobReservedBytes - intent.reservedBytes,
            updatedAt: record.failedAt,
          }).where(eq(workshopProfileUsage.profileId, intent.ownerProfileId)));
        }
        if (!(yield* markIntentFailed(transaction, intent, record.failureCode, record.failedAt))) {
          return yield* Effect.fail(new Error('Workshop entry-content failure lost its intent lock'));
        }
        const gcOutboxId = plannedObject
          ? (yield* schedulePlannedObjectDeletion(transaction, plannedObject.privateObjectId, record.gcOutboxId, record.failedAt))
          : null;
        return success(Object.freeze({ gcOutboxId }));
      }));
    },
  } satisfies WorkshopEntryContentPersistence<WorkshopDatabaseTransaction>);
}
