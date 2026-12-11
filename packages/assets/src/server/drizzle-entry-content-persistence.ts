import 'server-only';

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
  readAuthorizedDraftPackageScope,
  lockMaintenanceLedgers,
  lockNormalizationSettlementIntent,
  lockUsage,
  markIntentFailed,
  markIntentReady,
  reserveUploadIntent,
  schedulePlannedObjectDeletion,
  success,
  transferIntentReservation,
} from './drizzle-persistence-primitives';
import type {
  WorkshopEntryContentPersistence,
} from './persistence';

/** Locks the owner's reserved JSON intent under its editable Draft and usage ledger. */
async function lockReservedIntent(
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
  const [preliminary] = await transaction
    .select({
      packageRecordId: workshopImageUploadIntents.packageRecordId,
      draftId: workshopImageUploadIntents.draftId,
    })
    .from(workshopImageUploadIntents)
    .where(and(
      eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
      kindFilter,
      eq(workshopImageUploadIntents.environment, record.environment),
    ));
  if (!preliminary) return rejection('UPLOAD_INTENT_NOT_FOUND');
  if (preliminary.draftId === null) return rejection('DRAFT_NOT_EDITABLE');
  let usage: Awaited<ReturnType<typeof lockUsage>> | undefined;
  const scope = await lockEditableDraftScope(transaction, drafts, record.actor, preliminary.draftId, async lockedScope => {
    usage = await lockUsage(transaction, effectivePrivateResourceOwner(record.actor, lockedScope));
    return usage !== undefined;
  });
  if (!scope || scope.packageRecordId !== preliminary.packageRecordId || !usage) {
    return failure('DRAFT_NOT_EDITABLE');
  }
  const ownerProfileId = effectivePrivateResourceOwner(record.actor, scope);
  const [intent] = await transaction
    .select()
    .from(workshopImageUploadIntents)
    .where(and(
      eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
      eq(workshopImageUploadIntents.ownerProfileId, ownerProfileId),
      eq(workshopImageUploadIntents.packageRecordId, scope.packageRecordId),
      eq(workshopImageUploadIntents.draftId, preliminary.draftId),
    ))
    .for('update');
  if (!intent) return rejection('DRAFT_NOT_EDITABLE');
  if (intent.uploadDeadlineAt <= at) return rejection('UPLOAD_INTENT_EXPIRED');
  if (intent.state !== 'reserved' || intent.quotaReleasedAt !== null) {
    return failure('UPLOAD_INTENT_STATE_CONFLICT');
  }
  return success(Object.freeze({
    intent,
    packageRecordId: scope.packageRecordId,
    draftId: preliminary.draftId,
  }));
}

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
    async beginUpload(transaction, record) {
      const reserved = await reserveUploadIntent(transaction, drafts, {
        ...record,
        resourceKind: ENTRY_RESOURCE_KIND[record.resourceKind],
        declaredMediaType: WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
        reservedBytes: record.declaredByteLength,
      });
      if (!reserved.ok) return reserved;
      return success(Object.freeze({
        uploadIntentId: reserved.value.row.uploadIntentId,
        uploadDeadlineAt: reserved.value.row.uploadDeadlineAt,
        expiryOutboxId: reserved.value.expiryOutboxId,
      }));
    },

    async authorizeContent(transaction, record) {
      const locked = await lockReservedIntent(transaction, drafts, record, record.authorizedAt);
      if (!locked.ok) return locked;
      return success(Object.freeze({
        uploadIntentId: locked.value.intent.uploadIntentId,
        resourceKind: entryKindOfStored(locked.value.intent.resourceKind),
        declaredByteLength: locked.value.intent.declaredByteLength,
        uploadDeadlineAt: locked.value.intent.uploadDeadlineAt,
      }));
    },

    async rejectContent(transaction, record) {
      const [preliminary] = await transaction.select({
        draftId: workshopImageUploadIntents.draftId,
        packageRecordId: workshopImageUploadIntents.packageRecordId,
      })
        .from(workshopImageUploadIntents).where(and(
          eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
          inArray(workshopImageUploadIntents.resourceKind, WORKSHOP_STORED_ENTRY_RESOURCE_KINDS),
          eq(workshopImageUploadIntents.environment, record.environment),
        ));
      if (!preliminary?.draftId) return rejection('UPLOAD_INTENT_NOT_FOUND');
      const scope = await readAuthorizedDraftPackageScope(transaction, drafts, record.actor, preliminary.draftId);
      if (!scope) return rejection('UPLOAD_INTENT_NOT_FOUND');
      if (scope.packageRecordId !== preliminary.packageRecordId) return failure('UPLOAD_INTENT_NOT_FOUND');
      const result = await expireDrizzleWorkshopImageUpload(transaction, {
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
    },

    async claimContent(transaction, record) {
      const locked = await lockReservedIntent(transaction, drafts, record, record.claimedAt);
      if (!locked.ok) return locked;
      const { intent } = locked.value;
      if (intent.declaredByteLength !== record.receivedByteLength) {
        return failure('UPLOAD_DECLARED_SIZE_MISMATCH');
      }
      const [claimed] = await transaction.update(workshopImageUploadIntents).set({
        state: 'processing',
        updatedAt: record.claimedAt,
      }).where(and(
        eq(workshopImageUploadIntents.uploadIntentId, intent.uploadIntentId),
        eq(workshopImageUploadIntents.state, 'reserved'),
      )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
      if (!claimed) throw new Error('Workshop entry-content claim lost its intent lock');
      return success(Object.freeze({
        uploadIntentId: intent.uploadIntentId,
        ownerProfileId: intent.ownerProfileId,
        packageRecordId: locked.value.packageRecordId,
        draftId: locked.value.draftId,
        privateObjectId: intent.privateObjectId,
        environment: intent.environment,
        resourceKind: record.resourceKind,
        declaredByteLength: intent.declaredByteLength,
        uploadDeadlineAt: intent.uploadDeadlineAt,
      }));
    },

    async resolveContent(transaction, record) {
      const { claim, prepared } = record;
      const usage = await lockClaimLineageAndUsage(transaction, drafts, claim);
      if (!usage) return failure('UPLOAD_INTENT_STATE_CONFLICT');
      const intent = await lockClaimIntent(transaction, claim, record.resolvedAt);
      if (!intent) return failure('UPLOAD_INTENT_STATE_CONFLICT');
      if (
        intent.reservedBytes !== claim.declaredByteLength
        || intent.quotaReleasedAt !== null
        || usage.privateBlobReservedBytes < intent.reservedBytes
      ) {
        return failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      const existing = await lockLiveEntryContentObject(transaction, {
        environment: claim.environment,
        packageRecordId: claim.packageRecordId,
        resourceKind: claim.resourceKind,
        sha256: prepared.sha256,
      });
      const nextReserved = usage.privateBlobReservedBytes - intent.reservedBytes;

      if (existing) {
        if (existing.state === 'pending_delete' && existing.pendingDeleteAt !== null) {
          const handoff = await scheduleAssetGcCleanup(transaction, {
            outboxId: record.gcOutboxId,
            privateObjectId: existing.privateObjectId,
            availableAt: existing.pendingDeleteAt,
          });
          return success(Object.freeze({ kind: 'deleting' as const, gcOutboxId: handoff.outboxId }));
        }
        // A plan owns the object; attaching now could race it.
        if (existing.state !== 'active' || existing.quotaReleasedAt !== null) {
          return failure('PRIVATE_RESOURCE_BUSY');
        }
        await transaction.update(workshopProfileUsage).set({
          privateBlobReservedBytes: nextReserved,
          updatedAt: record.resolvedAt,
        }).where(eq(workshopProfileUsage.profileId, claim.ownerProfileId));
        if (!await markIntentReady(transaction, claim, record.resolvedAt, {
          resolvedPrivateObjectId: existing.privateObjectId,
          releaseReservation: true,
        })) {
          // Throwing rolls back the ledger release above, so the intent keeps
          // its reservation for failure settlement to release exactly once.
          throw markExpectedRejection(new WorkshopImageError(
            'UPLOAD_INTENT_EXPIRED',
            'The entry-content upload expired before reuse committed',
          ));
        }
        return success(Object.freeze({ kind: 'reused' as const, privateObjectId: existing.privateObjectId }));
      }

      const nextPrivate = usage.unpublishedPrivateBlobBytes + prepared.byteLength;
      if (nextPrivate + nextReserved > WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES) {
        return failure('PRIVATE_BLOB_QUOTA_EXCEEDED');
      }
      await insertPlannedEntryContentObject(transaction, {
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
      await transaction.update(workshopProfileUsage).set({
        privateBlobReservedBytes: nextReserved,
        unpublishedPrivateBlobBytes: nextPrivate,
        updatedAt: record.resolvedAt,
      }).where(eq(workshopProfileUsage.profileId, claim.ownerProfileId));
      if (!await transferIntentReservation(transaction, claim, record.resolvedAt)) {
        throw new Error('Workshop entry-content plan lost its reservation transfer');
      }
      return success(Object.freeze({
        kind: 'planned' as const,
        privateObjectId: claim.privateObjectId,
        pathname: record.pathname,
      }));
    },

    async finalizeContent(transaction, record) {
      const { claim } = record;
      if (!await lockClaimLineage(transaction, drafts, claim)) return failure('UPLOAD_INTENT_STATE_CONFLICT');
      const intent = await lockClaimIntent(transaction, claim, record.completedAt);
      if (!intent) return rejection('UPLOAD_INTENT_EXPIRED');
      const [object] = await transaction
        .select()
        .from(workshopPrivateImageObjects)
        .where(and(
          eq(workshopPrivateImageObjects.privateObjectId, claim.privateObjectId),
          eq(workshopPrivateImageObjects.sourceUploadIntentId, claim.uploadIntentId),
          eq(workshopPrivateImageObjects.packageRecordId, claim.packageRecordId),
        ))
        .for('update');
      if (!object || object.state !== 'planned' || intent.reservedBytes !== 0 || intent.quotaReleasedAt === null) {
        return failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      if (!await activatePlannedObject(transaction, {
        privateObjectId: object.privateObjectId,
        sourceUploadIntentId: claim.uploadIntentId,
        packageRecordId: claim.packageRecordId,
        blobUrl: record.blobUrl,
        etag: record.etag,
        activatedAt: record.completedAt,
      })) {
        return failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      if (!await markIntentReady(transaction, claim, record.completedAt, {
        resolvedPrivateObjectId: object.privateObjectId,
      })) {
        throw markExpectedRejection(new WorkshopImageError(
          'UPLOAD_INTENT_EXPIRED',
          'The entry-content upload expired before finalization committed',
        ));
      }
      return success(null);
    },

    async failContent(transaction, record) {
      const { claim } = record;
      const ledgers = await lockMaintenanceLedgers(transaction, [claim.packageRecordId], [claim.ownerProfileId]);
      const usage = ledgers.get(claim.ownerProfileId);
      if (!usage) return failure('UPLOAD_INTENT_STATE_CONFLICT');
      const intent = await lockNormalizationSettlementIntent(transaction, claim);
      if (!intent) return failure('UPLOAD_INTENT_STATE_CONFLICT');
      const [plannedObject] = await transaction
        .select({
          privateObjectId: workshopPrivateImageObjects.privateObjectId,
          sourceUploadIntentId: workshopPrivateImageObjects.sourceUploadIntentId,
          state: workshopPrivateImageObjects.state,
          referenceCount: workshopPrivateImageObjects.referenceCount,
        })
        .from(workshopPrivateImageObjects)
        .where(eq(workshopPrivateImageObjects.privateObjectId, claim.privateObjectId))
        .for('update');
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
        await transaction.update(workshopProfileUsage).set({
          privateBlobReservedBytes: usage.privateBlobReservedBytes - intent.reservedBytes,
          updatedAt: record.failedAt,
        }).where(eq(workshopProfileUsage.profileId, intent.ownerProfileId));
      }
      if (!await markIntentFailed(transaction, intent, record.failureCode, record.failedAt)) {
        throw new Error('Workshop entry-content failure lost its intent lock');
      }
      const gcOutboxId = plannedObject
        ? await schedulePlannedObjectDeletion(transaction, plannedObject.privateObjectId, record.gcOutboxId, record.failedAt)
        : null;
      return success(Object.freeze({ gcOutboxId }));
    },
  } satisfies WorkshopEntryContentPersistence<WorkshopDatabaseTransaction>);
}
