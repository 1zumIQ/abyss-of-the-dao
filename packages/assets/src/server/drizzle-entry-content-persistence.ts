import 'server-only';

import {
  WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES,
  WorkshopImageError,
} from '@daoyuan/domain/assets';
import {
  WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
  type EntryContentSourceV1,
} from '@daoyuan/domain/entry-content/resource';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopImageUploadIntents,
  workshopPrivateImageObjects,
  workshopProfileUsage,
} from '@daoyuan/database/workshop/schema';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';

import type { WorkshopImageDraftUpdatePort } from './draft-update-port';
import {
  ENTRY_RESOURCE_KIND,
  entryKindOfStored,
  entryUuid,
  insertPlannedEntryContentObject,
  lockLiveEntryContentObject,
  STORED_ENTRY_RESOURCE_KINDS,
} from './drizzle-entry-content-primitives';
import { expireDrizzleWorkshopImageUpload } from './drizzle-expiry-persistence';
import {
  activatePlannedObject,
  failure,
  lockClaimIntent,
  lockClaimLineage,
  lockEditableDraftScope,
  lockMaintenanceLedgers,
  lockNormalizationSettlementIntent,
  lockUsage,
  mapAuthoringFailure,
  markIntentFailed,
  markIntentReady,
  reserveUploadIntent,
  schedulePlannedObjectDeletion,
  success,
  transferIntentReservation,
} from './drizzle-persistence-primitives';
import type {
  AttachEntryContentRecord,
  PersistedAttachedEntryContent,
  WorkshopEntryContentPersistence,
  WorkshopEntryResourceDraftReducers,
  WorkshopImagePersistenceResult,
} from './persistence';

/** Locks the owner's reserved JSON intent under its editable Draft and usage ledger. */
async function lockReservedIntent(
  transaction: WorkshopDatabaseTransaction,
  record: Parameters<WorkshopEntryContentPersistence<WorkshopDatabaseTransaction>['claimContent']>[1]
    | Parameters<WorkshopEntryContentPersistence<WorkshopDatabaseTransaction>['authorizeContent']>[1],
  at: Date,
) {
  // Authorization reads whichever entry kind the intent was begun as.
  const kindFilter = 'resourceKind' in record
    ? eq(workshopImageUploadIntents.resourceKind, ENTRY_RESOURCE_KIND[record.resourceKind])
    : inArray(workshopImageUploadIntents.resourceKind, STORED_ENTRY_RESOURCE_KINDS);
  const [preliminary] = await transaction
    .select({
      packageRecordId: workshopImageUploadIntents.packageRecordId,
      draftId: workshopImageUploadIntents.draftId,
    })
    .from(workshopImageUploadIntents)
    .where(and(
      eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
      kindFilter,
      eq(workshopImageUploadIntents.ownerProfileId, record.actor.profileId),
      eq(workshopImageUploadIntents.environment, record.environment),
    ));
  if (!preliminary) return failure('UPLOAD_INTENT_NOT_FOUND');
  if (preliminary.packageRecordId === null || preliminary.draftId === null) {
    return failure('DRAFT_NOT_EDITABLE');
  }
  let usage: Awaited<ReturnType<typeof lockUsage>> | undefined;
  const scope = await lockEditableDraftScope(transaction, record.actor, preliminary.draftId, async () => {
    usage = await lockUsage(transaction, record.actor.profileId);
    return usage !== undefined;
  });
  if (!scope || scope.packageRecordId !== preliminary.packageRecordId || !usage) {
    return failure('DRAFT_NOT_EDITABLE');
  }
  const [intent] = await transaction
    .select()
    .from(workshopImageUploadIntents)
    .where(and(
      eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
      eq(workshopImageUploadIntents.packageRecordId, scope.packageRecordId),
      eq(workshopImageUploadIntents.draftId, preliminary.draftId),
    ))
    .for('update');
  if (!intent) return failure('DRAFT_NOT_EDITABLE');
  if (intent.uploadDeadlineAt <= at) return failure('UPLOAD_INTENT_EXPIRED');
  if (intent.state !== 'reserved' || intent.quotaReleasedAt !== null) {
    return failure('UPLOAD_INTENT_STATE_CONFLICT');
  }
  return success(Object.freeze({
    intent,
    packageRecordId: scope.packageRecordId,
    draftId: preliminary.draftId,
  }));
}

function sourceIsObject(source: EntryContentSourceV1 | undefined, privateObjectId: string): boolean {
  return source?.privateObjectId === privateObjectId;
}

/**
 * Regex/script resource persistence on the image upload lifecycle tables.
 * JSON preparation reserves only the declared bytes and takes no image
 * normalization permit. Equal canonical bytes of one package share a single
 * object, so attachment accepts an object other owners already reference.
 */
export function createDrizzleWorkshopEntryContentPersistence(
  draftUpdates: WorkshopImageDraftUpdatePort,
  entryReducers: WorkshopEntryResourceDraftReducers,
): WorkshopEntryContentPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    async beginUpload(transaction, record) {
      const reserved = await reserveUploadIntent(transaction, {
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
      const locked = await lockReservedIntent(transaction, record, record.authorizedAt);
      if (!locked.ok) return locked;
      return success(Object.freeze({
        uploadIntentId: locked.value.intent.uploadIntentId,
        resourceKind: entryKindOfStored(locked.value.intent.resourceKind),
        declaredByteLength: locked.value.intent.declaredByteLength,
        uploadDeadlineAt: locked.value.intent.uploadDeadlineAt,
      }));
    },

    async rejectContent(transaction, record) {
      const result = await expireDrizzleWorkshopImageUpload(transaction, {
        environment: record.environment,
        uploadIntentId: record.uploadIntentId,
        now: record.rejectedAt,
        gcOutboxId: record.gcOutboxId,
        cause: 'cancel',
        ownerProfileId: record.actor.profileId,
        expectedStates: ['reserved'],
      });
      if (result.status === 'not_found') return failure('UPLOAD_INTENT_NOT_FOUND');
      if (result.status !== 'completed') return failure('UPLOAD_INTENT_STATE_CONFLICT');
      return success(null);
    },

    async claimContent(transaction, record) {
      const locked = await lockReservedIntent(transaction, record, record.claimedAt);
      if (!locked.ok) return locked;
      const { intent } = locked.value;
      if (intent.declaredByteLength !== record.receivedByteLength) {
        return failure('UPLOAD_DECLARED_SIZE_MISMATCH');
      }
      const [claimed] = await transaction.update(workshopImageUploadIntents).set({
        state: 'processing',
        leaseId: record.leaseId,
        leaseAcquiredAt: record.claimedAt,
        attemptCount: intent.attemptCount + 1,
        updatedAt: record.claimedAt,
      }).where(and(
        eq(workshopImageUploadIntents.uploadIntentId, intent.uploadIntentId),
        eq(workshopImageUploadIntents.state, 'reserved'),
        isNull(workshopImageUploadIntents.leaseId),
      )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
      if (!claimed) throw new Error('Workshop entry-content claim lost its intent lock');
      return success(Object.freeze({
        uploadIntentId: intent.uploadIntentId,
        leaseId: record.leaseId,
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
      let usage: Awaited<ReturnType<typeof lockUsage>> | undefined;
      if (!await lockClaimLineage(transaction, claim, async () => {
        usage = await lockUsage(transaction, claim.ownerProfileId);
        return usage !== undefined;
      })) {
        return failure('UPLOAD_INTENT_STATE_CONFLICT');
      }
      if (!usage) return failure('PRIVATE_BLOB_QUOTA_EXCEEDED');
      const intent = await lockClaimIntent(transaction, claim, true, record.resolvedAt);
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
        // A plan or a deletion owns the object; attaching now could race either.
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
          return failure('UPLOAD_INTENT_EXPIRED');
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
      if (!await lockClaimLineage(transaction, claim)) return failure('UPLOAD_INTENT_STATE_CONFLICT');
      const intent = await lockClaimIntent(transaction, claim, true, record.completedAt);
      if (!intent) return failure('UPLOAD_INTENT_EXPIRED');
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
        throw new WorkshopImageError(
          'UPLOAD_INTENT_EXPIRED',
          'The entry-content upload expired before finalization committed',
        );
      }
      return success(null);
    },

    async failContent(transaction, record) {
      const { claim } = record;
      const ledgers = await lockMaintenanceLedgers(transaction, [claim.packageRecordId], [claim.ownerProfileId]);
      const usage = ledgers.get(claim.ownerProfileId);
      if (!usage) return failure('PRIVATE_BLOB_QUOTA_EXCEEDED');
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
        return failure('PRIVATE_BLOB_QUOTA_EXCEEDED');
      }
      if (intent.reservedBytes > 0) {
        await transaction.update(workshopProfileUsage).set({
          privateBlobReservedBytes: usage.privateBlobReservedBytes - intent.reservedBytes,
          updatedAt: record.failedAt,
        }).where(eq(workshopProfileUsage.profileId, intent.ownerProfileId));
      }
      if (!await markIntentFailed(transaction, intent, claim.leaseId, record.failureCode, record.failedAt)) {
        throw new Error('Workshop entry-content failure lost its intent lock');
      }
      const gcOutboxId = plannedObject
        ? await schedulePlannedObjectDeletion(transaction, plannedObject.privateObjectId, record.gcOutboxId, record.failedAt)
        : null;
      return success(Object.freeze({ gcOutboxId }));
    },

    async attachContent(transaction, record) {
      const replay = await readEntryContentAttachmentReplay(transaction, record);
      if (replay) return replay;

      const mutation = await draftUpdates.apply(transaction, {
        actor: record.actor,
        draftId: record.draftId,
        expectedRevision: record.expectedRevision,
        requiredPrivateUsageProfileIds: [record.actor.profileId],
      }, async ({ transaction: readTransaction, lockedDraft }) => {
        const [intent] = await readTransaction
          .select()
          .from(workshopImageUploadIntents)
          .where(and(
            eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
            inArray(workshopImageUploadIntents.resourceKind, STORED_ENTRY_RESOURCE_KINDS),
            eq(workshopImageUploadIntents.ownerProfileId, record.actor.profileId),
            eq(workshopImageUploadIntents.packageRecordId, lockedDraft.packageRecordId),
            eq(workshopImageUploadIntents.draftId, record.draftId),
            eq(workshopImageUploadIntents.environment, record.environment),
          ))
          .for('update');
        if (!intent) throw new WorkshopImageError(
          'UPLOAD_INTENT_NOT_FOUND',
          'The requested entry-content upload does not exist',
        );
        if (intent.state !== 'ready' || intent.resolvedPrivateObjectId === null) {
          throw new WorkshopImageError(
            'UPLOAD_INTENT_STATE_CONFLICT',
            'The entry-content upload is not ready to attach',
          );
        }
        if (intent.uploadDeadlineAt <= record.attachedAt) throw new WorkshopImageError(
          'UPLOAD_INTENT_EXPIRED',
          'The entry-content upload has expired before attachment',
        );
        const type = entryKindOfStored(intent.resourceKind);
        if (type === 'script' && !record.scriptAuthoringEnabled) throw new WorkshopImageError(
          'SCRIPT_AUTHORING_UNAVAILABLE',
          'Script authoring is not available',
        );
        const [object] = await readTransaction
          .select()
          .from(workshopPrivateImageObjects)
          .where(and(
            eq(workshopPrivateImageObjects.privateObjectId, intent.resolvedPrivateObjectId),
            eq(workshopPrivateImageObjects.packageRecordId, lockedDraft.packageRecordId),
            eq(workshopPrivateImageObjects.environment, record.environment),
            eq(workshopPrivateImageObjects.resourceKind, intent.resourceKind),
          ))
          .for('update');
        // Unlike an image, an equal resource may already back other entries.
        if (!object || object.state !== 'active' || object.quotaReleasedAt !== null) {
          throw new WorkshopImageError(
            'PRIVATE_IMAGE_NOT_AVAILABLE',
            'The entry-content resource is not referenceable',
          );
        }
        const source: EntryContentSourceV1 = {
          kind: 'draft_private',
          privateObjectId: object.privateObjectId,
          blobId: object.blobId,
          byteLength: object.byteLength,
        };

        let draft: typeof lockedDraft.draft;
        let entryId: string;
        if (record.operation.kind === 'create') {
          const { operation } = record;
          const created = entryReducers.create(lockedDraft.draft, {
            type,
            metadata: operation.metadata,
            source,
          }, { entryId: () => operation.entryId, regexId: () => operation.regexId });
          draft = created.draft;
          entryId = created.entryId;
        } else {
          entryId = record.operation.entryId;
          const current = lockedDraft.draft.entries[entryId];
          if (!current) throw new WorkshopImageError('ENTRY_NOT_FOUND', 'The Draft entry does not exist');
          if (current.type !== type) throw new WorkshopImageError(
            'ENTRY_CONTENT_KIND_MISMATCH',
            'A replacement resource must have the entry kind',
          );
          const currentSource = (current as { source?: EntryContentSourceV1 }).source;
          // The same resource leaves the Draft unchanged, inherited source included.
          draft = sourceIsObject(currentSource, object.privateObjectId)
            ? lockedDraft.draft
            : entryReducers.replace(lockedDraft.draft, entryId, { type, source });
        }
        const created = record.operation.kind === 'create';
        return {
          draft,
          changedSlices: [
            { kind: 'entry' as const, itemKey: entryId },
            ...(created ? [{ kind: 'ordering' as const, itemKey: '' as const }] : []),
          ],
          identityDelta: {
            createdEntryIds: created ? [entryId] : [],
            deletedEntryIds: [],
            createdAssetIds: [],
            deletedAssetIds: [],
          },
          result: { entryId },
          async afterWrite({ transaction: writeTransaction, savedDraft }) {
            const [attached] = await writeTransaction.update(workshopImageUploadIntents).set({
              state: 'attached',
              attachmentFingerprint: record.mutationFingerprint,
              attachedEntryId: entryUuid(entryId),
              attachedDraftRevision: savedDraft.revision,
              attachedAt: record.attachedAt,
              updatedAt: record.attachedAt,
            }).where(and(
              eq(workshopImageUploadIntents.uploadIntentId, intent.uploadIntentId),
              eq(workshopImageUploadIntents.state, 'ready'),
              sql`${workshopImageUploadIntents.uploadDeadlineAt} > clock_timestamp()`,
            )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
            if (!attached) throw new WorkshopImageError(
              'UPLOAD_INTENT_EXPIRED',
              'The entry-content upload expired before the attachment committed',
            );
          },
        };
      });
      if (!mutation.ok) {
        const committedReplay = await readEntryContentAttachmentReplay(transaction, record);
        return committedReplay ?? mapAuthoringFailure(mutation.code);
      }
      const { savedDraft } = mutation.value;
      return success(Object.freeze({
        draftId: record.draftId,
        entryId: mutation.value.result.entryId,
        revision: savedDraft.revision,
        status: savedDraft.changed === false ? 'unchanged' as const : 'attached' as const,
      }));
    },
  } satisfies WorkshopEntryContentPersistence<WorkshopDatabaseTransaction>);
}

async function readEntryContentAttachmentReplay(
  transaction: WorkshopDatabaseTransaction,
  record: AttachEntryContentRecord,
): Promise<WorkshopImagePersistenceResult<PersistedAttachedEntryContent> | null> {
  const [intent] = await transaction
    .select({
      state: workshopImageUploadIntents.state,
      draftId: workshopImageUploadIntents.draftId,
      attachmentFingerprint: workshopImageUploadIntents.attachmentFingerprint,
      attachedEntryId: workshopImageUploadIntents.attachedEntryId,
      attachedDraftRevision: workshopImageUploadIntents.attachedDraftRevision,
    })
    .from(workshopImageUploadIntents)
    .where(and(
      eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
      inArray(workshopImageUploadIntents.resourceKind, STORED_ENTRY_RESOURCE_KINDS),
      eq(workshopImageUploadIntents.ownerProfileId, record.actor.profileId),
      eq(workshopImageUploadIntents.environment, record.environment),
    ));
  if (!intent || intent.state !== 'attached') return null;
  if (
    intent.draftId !== record.draftId
    || intent.attachmentFingerprint !== record.mutationFingerprint
    || intent.attachedEntryId === null
    || intent.attachedDraftRevision === null
  ) {
    return failure('UPLOAD_INTENT_STATE_CONFLICT');
  }
  return success(Object.freeze({
    draftId: record.draftId,
    entryId: `entry_${intent.attachedEntryId}`,
    revision: intent.attachedDraftRevision,
    status: 'attached' as const,
  }));
}
