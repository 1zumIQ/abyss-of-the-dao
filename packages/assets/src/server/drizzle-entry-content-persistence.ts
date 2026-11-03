import 'server-only';

import {
  WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES,
  WorkshopImageError,
} from '@daoyuan/domain/assets';
import { WORKSHOP_ENTRY_CONTENT_PROFILE } from '@daoyuan/domain/assets/entry-content';
import {
  WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
  type EntryContentSourceV1,
  type WorkshopEntryResourceKind,
} from '@daoyuan/domain/entry-content/resource';
import { scheduleAssetGcCleanup } from '@daoyuan/database/workshop/cleanup-outbox';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopImageUploadIntents,
  workshopPrivateImageObjects,
  workshopProfileUsage,
} from '@daoyuan/database/workshop/schema';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';

import type { WorkshopImageDraftUpdatePort } from './draft-update-port';
import { expireDrizzleWorkshopImageUpload } from './drizzle-expiry-persistence';
import {
  failure,
  lockClaimIntent,
  lockClaimLineage,
  lockEditableDraftScope,
  lockMaintenanceLedgers,
  lockNormalizationSettlementIntent,
  lockUsage,
  mapAuthoringFailure,
  reserveUploadIntent,
  success,
} from './drizzle-persistence-primitives';
import type {
  AttachEntryContentRecord,
  PersistedAttachedEntryContent,
  WorkshopEntryContentPersistence,
  WorkshopEntryResourceDraftReducers,
  WorkshopImagePersistenceResult,
} from './persistence';

const RESOURCE_KIND = Object.freeze({
  regex: 'regex_entry',
  script: 'script_entry',
} as const satisfies Record<WorkshopEntryResourceKind, string>);

const LIVE_OBJECT_STATES = ['planned', 'active', 'pending_delete'] as const;

function entryUuid(entryId: string): string {
  return entryId.slice('entry_'.length);
}

/** Locks the owner's reserved JSON intent under its editable Draft and usage ledger. */
async function lockReservedIntent(
  transaction: WorkshopDatabaseTransaction,
  record: Parameters<WorkshopEntryContentPersistence<WorkshopDatabaseTransaction>['claimContent']>[1]
    | Parameters<WorkshopEntryContentPersistence<WorkshopDatabaseTransaction>['authorizeContent']>[1],
  at: Date,
) {
  const [preliminary] = await transaction
    .select({
      packageRecordId: workshopImageUploadIntents.packageRecordId,
      draftId: workshopImageUploadIntents.draftId,
    })
    .from(workshopImageUploadIntents)
    .where(and(
      eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
      eq(workshopImageUploadIntents.resourceKind, RESOURCE_KIND[record.resourceKind]),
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
        resourceKind: RESOURCE_KIND[record.resourceKind],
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
        resourceKind: record.resourceKind,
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
      const [existing] = await transaction
        .select()
        .from(workshopPrivateImageObjects)
        .where(and(
          eq(workshopPrivateImageObjects.environment, claim.environment),
          eq(workshopPrivateImageObjects.packageRecordId, claim.packageRecordId),
          eq(workshopPrivateImageObjects.resourceKind, RESOURCE_KIND[claim.resourceKind]),
          eq(workshopPrivateImageObjects.sha256, prepared.sha256),
          inArray(workshopPrivateImageObjects.state, LIVE_OBJECT_STATES),
        ))
        .for('update');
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
        const [ready] = await transaction.update(workshopImageUploadIntents).set({
          state: 'ready',
          resolvedPrivateObjectId: existing.privateObjectId,
          reservedBytes: 0,
          quotaReleasedAt: record.resolvedAt,
          readyAt: record.resolvedAt,
          leaseId: null,
          leaseAcquiredAt: null,
          updatedAt: record.resolvedAt,
        }).where(and(
          eq(workshopImageUploadIntents.uploadIntentId, intent.uploadIntentId),
          eq(workshopImageUploadIntents.state, 'processing'),
          eq(workshopImageUploadIntents.leaseId, claim.leaseId),
          sql`${workshopImageUploadIntents.uploadDeadlineAt} > clock_timestamp()`,
        )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
        if (!ready) return failure('UPLOAD_INTENT_EXPIRED');
        return success(Object.freeze({ kind: 'reused' as const, privateObjectId: existing.privateObjectId }));
      }

      const nextPrivate = usage.unpublishedPrivateBlobBytes + prepared.byteLength;
      if (nextPrivate + nextReserved > WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES) {
        return failure('PRIVATE_BLOB_QUOTA_EXCEEDED');
      }
      await transaction.insert(workshopPrivateImageObjects).values({
        privateObjectId: claim.privateObjectId,
        sourceUploadIntentId: claim.uploadIntentId,
        ownerProfileId: claim.ownerProfileId,
        packageRecordId: claim.packageRecordId,
        environment: claim.environment,
        resourceKind: RESOURCE_KIND[claim.resourceKind],
        state: 'planned',
        pathname: record.pathname,
        blobId: prepared.blobId,
        sha256: prepared.sha256,
        mimeType: WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
        normalizerVersion: WORKSHOP_ENTRY_CONTENT_PROFILE,
        byteLength: prepared.byteLength,
        entryContentVersion: prepared.contentVersion,
        createdAt: record.resolvedAt,
        updatedAt: record.resolvedAt,
      });
      await transaction.update(workshopProfileUsage).set({
        privateBlobReservedBytes: nextReserved,
        unpublishedPrivateBlobBytes: nextPrivate,
        updatedAt: record.resolvedAt,
      }).where(eq(workshopProfileUsage.profileId, claim.ownerProfileId));
      const [transferred] = await transaction.update(workshopImageUploadIntents).set({
        reservedBytes: 0,
        quotaReleasedAt: record.resolvedAt,
        updatedAt: record.resolvedAt,
      }).where(and(
        eq(workshopImageUploadIntents.uploadIntentId, intent.uploadIntentId),
        eq(workshopImageUploadIntents.state, 'processing'),
        eq(workshopImageUploadIntents.leaseId, claim.leaseId),
        isNull(workshopImageUploadIntents.quotaReleasedAt),
      )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
      if (!transferred) throw new Error('Workshop entry-content plan lost its reservation transfer');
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
      await transaction.update(workshopPrivateImageObjects).set({
        state: 'active',
        blobUrl: record.blobUrl,
        etag: record.etag,
        unreferencedAt: record.completedAt,
        updatedAt: record.completedAt,
      }).where(and(
        eq(workshopPrivateImageObjects.privateObjectId, object.privateObjectId),
        eq(workshopPrivateImageObjects.state, 'planned'),
      ));
      const [ready] = await transaction.update(workshopImageUploadIntents).set({
        state: 'ready',
        resolvedPrivateObjectId: object.privateObjectId,
        readyAt: record.completedAt,
        leaseId: null,
        leaseAcquiredAt: null,
        updatedAt: record.completedAt,
      }).where(and(
        eq(workshopImageUploadIntents.uploadIntentId, intent.uploadIntentId),
        eq(workshopImageUploadIntents.state, 'processing'),
        eq(workshopImageUploadIntents.leaseId, claim.leaseId),
        sql`${workshopImageUploadIntents.uploadDeadlineAt} > clock_timestamp()`,
      )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
      if (!ready) throw new WorkshopImageError(
        'UPLOAD_INTENT_EXPIRED',
        'The entry-content upload expired before finalization committed',
      );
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
      const [failed] = await transaction.update(workshopImageUploadIntents).set({
        state: 'failed',
        failureCode: record.failureCode,
        reservedBytes: 0,
        quotaReleasedAt: intent.quotaReleasedAt ?? record.failedAt,
        failedAt: record.failedAt,
        leaseId: null,
        leaseAcquiredAt: null,
        updatedAt: record.failedAt,
      }).where(and(
        eq(workshopImageUploadIntents.uploadIntentId, intent.uploadIntentId),
        eq(workshopImageUploadIntents.state, 'processing'),
        eq(workshopImageUploadIntents.leaseId, claim.leaseId),
      )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
      if (!failed) throw new Error('Workshop entry-content failure lost its intent lock');

      if (!plannedObject) return success(Object.freeze({ gcOutboxId: null }));
      const [pendingDelete] = await transaction.update(workshopPrivateImageObjects).set({
        state: 'pending_delete',
        pendingDeleteAt: record.failedAt,
        deleteNextAttemptAt: record.failedAt,
        updatedAt: record.failedAt,
      }).where(and(
        eq(workshopPrivateImageObjects.privateObjectId, plannedObject.privateObjectId),
        eq(workshopPrivateImageObjects.state, 'planned'),
      )).returning({ privateObjectId: workshopPrivateImageObjects.privateObjectId });
      if (!pendingDelete) throw new Error('Workshop entry-content failure lost its planned object');
      const handoff = await scheduleAssetGcCleanup(transaction, {
        outboxId: record.gcOutboxId,
        privateObjectId: pendingDelete.privateObjectId,
        availableAt: record.failedAt,
      });
      return success(Object.freeze({ gcOutboxId: handoff.created ? handoff.outboxId : null }));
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
            inArray(workshopImageUploadIntents.resourceKind, ['regex_entry', 'script_entry']),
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
        const type: WorkshopEntryResourceKind = intent.resourceKind === 'regex_entry' ? 'regex' : 'script';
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
      inArray(workshopImageUploadIntents.resourceKind, ['regex_entry', 'script_entry']),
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
