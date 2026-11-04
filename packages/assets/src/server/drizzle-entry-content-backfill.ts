import 'server-only';

import { createHash } from 'node:crypto';

import {
  buildPrivateEntryContentBlobPathname,
  type WorkshopBlobStorePort,
} from '@daoyuan/blob/workshop';
import { scheduleAssetExpiryCleanup } from '@daoyuan/database/workshop/cleanup-outbox';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopImageUploadIntents,
  workshopProfileUsage,
} from '@daoyuan/database/workshop/schema';
import { WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES } from '@daoyuan/domain/assets';
import {
  WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
  type EntryContentSourceV1,
  type WorkshopEntryResourceKind,
} from '@daoyuan/domain/entry-content/resource';
import { and, eq, isNotNull, sql } from 'drizzle-orm';

import {
  ENTRY_RESOURCE_KIND,
  entryUuid,
  insertPlannedEntryContentObject,
  lockLiveEntryContentObject,
} from './drizzle-entry-content-primitives';
import {
  activatePlannedObject,
  lockMaintenanceLedgers,
  markIntentReady,
  transferIntentReservation,
} from './drizzle-persistence-primitives';
import { identifyEntryContentBytes, putEntryContentObject } from './entry-content-object';
import type { WorkshopImageTransactionRunner } from './operation-primitives';

/**
 * Synthetic backfill uploads stay open for a day, so their scheduled expiry
 * cannot race a package's conversion however long its resource writes take.
 * An upload that is never attached still expires and releases its object.
 */
export const WORKSHOP_ENTRY_CONTENT_BACKFILL_UPLOAD_DEADLINE_MS = 24 * 60 * 60 * 1000;

/**
 * Raised before a historical resource would be charged past the owner's
 * private-blob allowance, instead of the ledger's range check firing. The
 * backfill plan's capacity preflight reports the same owners up front.
 */
export class EntryContentBackfillCapacityError extends Error {
  override readonly name = 'EntryContentBackfillCapacityError';
  readonly quotaBytes = WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES;

  constructor(
    readonly ownerProfileId: string,
    readonly chargedBytes: number,
    readonly requestedBytes: number,
    options?: ErrorOptions,
  ) {
    super(
      `Owner ${ownerProfileId} has ${chargedBytes} private-blob bytes charged; a ${requestedBytes}-byte `
      + `entry-content resource would exceed the ${WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES}-byte private-blob allowance`,
      options,
    );
  }
}

/**
 * A backfill's synthetic upload is the only intent opened for a day; an
 * interactive upload's deadline is minutes away from its creation.
 */
function isBackfillSyntheticIntent(intent: Readonly<{ createdAt: Date; uploadDeadlineAt: Date }>): boolean {
  return intent.uploadDeadlineAt.getTime() - intent.createdAt.getTime()
    === WORKSHOP_ENTRY_CONTENT_BACKFILL_UPLOAD_DEADLINE_MS;
}

/**
 * Opens the maintenance-only exception to the frozen-row, Draft-storage,
 * reference-binding and upload-intent guards for the rest of the transaction.
 * Only the maintenance-window entry-content backfill may call this.
 */
export async function enterEntryContentBackfill(transaction: WorkshopDatabaseTransaction): Promise<void> {
  await transaction.execute(sql`select set_config('daoyuan.workshop_entry_content_backfill', 'on', true)`);
}

export type EntryContentBackfillStore = Readonly<{
  runTransaction: WorkshopImageTransactionRunner<WorkshopDatabaseTransaction>;
  privateStore: Pick<WorkshopBlobStorePort<'private'>, 'put'>;
  environment: 'preview' | 'production';
  now: () => Date;
  generateId: () => string;
}>;

export type StoredBackfillEntryContent = Readonly<{
  status: 'created' | 'reused';
  /** The synthetic upload to attach once references exist; null for a reused object. */
  uploadIntentId: string | null;
  source: Pick<EntryContentSourceV1, 'privateObjectId' | 'blobId' | 'byteLength'>;
}>;

/**
 * Stores one existing Regex/script body through the upload lifecycle: a
 * synthetic intent owned by the package's newest Draft with its expiry
 * handoff, a planned object charged to the owner, the verified R2 write and
 * activation. Soft-deleted packages convert too.
 *
 * Accounting: a historical resource is charged to the owner's private-blob
 * space (`unpublished_private_blob_bytes`) exactly like a new upload, once per
 * package and canonical body. An equal active object of the package is reused
 * without a charge. A charge that would exceed the allowance throws
 * {@link EntryContentBackfillCapacityError} before anything is written.
 *
 * Resumption: a planned object left by an interrupted run (its R2 write or
 * activation failed) whose synthetic upload is still processing before its
 * deadline is resumed under that upload's lease. The content-addressed write
 * is repeated and the object activated without charging it again.
 */
export async function storeBackfillEntryContentResource(
  store: EntryContentBackfillStore,
  record: Readonly<{
    packageRecordId: string;
    ownerProfileId: string;
    draftId: string;
    type: WorkshopEntryResourceKind;
    canonicalBytes: Uint8Array;
    contentVersion: number;
  }>,
): Promise<StoredBackfillEntryContent> {
  const identity = identifyEntryContentBytes(record.canonicalBytes);
  const pathname = buildPrivateEntryContentBlobPathname({
    packageRecordId: record.packageRecordId,
    sha256: identity.sha256,
  });
  const planned = await store.runTransaction(async (transaction) => {
    await enterEntryContentBackfill(transaction);
    const ledgers = await lockMaintenanceLedgers(transaction, [record.packageRecordId], [record.ownerProfileId]);
    const usage = ledgers.get(record.ownerProfileId);
    if (!usage) throw new Error('The package owner has no usage ledger');
    const existing = await lockLiveEntryContentObject(transaction, {
      environment: store.environment,
      packageRecordId: record.packageRecordId,
      resourceKind: record.type,
      sha256: identity.sha256,
    });
    if (existing) {
      if (existing.state === 'active' && existing.quotaReleasedAt === null) {
        return { kind: 'reused' as const, privateObjectId: existing.privateObjectId };
      }
      if (existing.state === 'planned' && existing.quotaReleasedAt === null && existing.pathname === pathname) {
        const lease = await lockResumableBackfillUpload(transaction, {
          privateObjectId: existing.privateObjectId,
          sourceUploadIntentId: existing.sourceUploadIntentId,
          ownerProfileId: record.ownerProfileId,
          packageRecordId: record.packageRecordId,
          environment: store.environment,
          resourceKind: record.type,
        });
        if (lease) return { kind: 'planned' as const, privateObjectId: existing.privateObjectId, lease };
      }
      throw new Error(`Entry-content object ${existing.privateObjectId} is busy (${existing.state})`);
    }
    const chargedBytes = usage.unpublishedPrivateBlobBytes + usage.privateBlobReservedBytes;
    if (chargedBytes + identity.byteLength > WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES) {
      throw new EntryContentBackfillCapacityError(record.ownerProfileId, chargedBytes, identity.byteLength);
    }

    const createdAt = store.now();
    const lease = { uploadIntentId: store.generateId(), leaseId: store.generateId() };
    const privateObjectId = store.generateId();
    const uploadDeadlineAt = new Date(createdAt.getTime() + WORKSHOP_ENTRY_CONTENT_BACKFILL_UPLOAD_DEADLINE_MS);
    await transaction.insert(workshopImageUploadIntents).values({
      uploadIntentId: lease.uploadIntentId,
      clientRequestId: store.generateId(),
      ownerProfileId: record.ownerProfileId,
      packageRecordId: record.packageRecordId,
      draftId: record.draftId,
      environment: store.environment,
      resourceKind: ENTRY_RESOURCE_KIND[record.type],
      state: 'processing',
      declaredByteLength: identity.byteLength,
      declaredMediaType: WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
      reservedBytes: identity.byteLength,
      privateObjectId,
      leaseId: lease.leaseId,
      leaseAcquiredAt: createdAt,
      attemptCount: 1,
      uploadDeadlineAt,
      createdAt,
      updatedAt: createdAt,
    });
    await scheduleAssetExpiryCleanup(transaction, {
      outboxId: store.generateId(),
      uploadIntentId: lease.uploadIntentId,
      availableAt: uploadDeadlineAt,
    });
    await insertPlannedEntryContentObject(transaction, {
      privateObjectId,
      uploadIntentId: lease.uploadIntentId,
      ownerProfileId: record.ownerProfileId,
      packageRecordId: record.packageRecordId,
      environment: store.environment,
      resourceKind: record.type,
      pathname,
      blobId: identity.blobId,
      sha256: identity.sha256,
      byteLength: identity.byteLength,
      contentVersion: record.contentVersion,
      plannedAt: createdAt,
    });
    // The reservation becomes canonical object bytes, as a planned upload's does.
    await transaction.update(workshopProfileUsage).set({
      unpublishedPrivateBlobBytes: usage.unpublishedPrivateBlobBytes + identity.byteLength,
      updatedAt: createdAt,
    }).where(eq(workshopProfileUsage.profileId, record.ownerProfileId));
    if (!await transferIntentReservation(transaction, lease, createdAt)) {
      throw new Error('The entry-content backfill lost its reservation transfer');
    }
    return { kind: 'planned' as const, privateObjectId, lease };
  });
  const source = Object.freeze({
    privateObjectId: planned.privateObjectId,
    blobId: identity.blobId,
    byteLength: identity.byteLength,
  });
  if (planned.kind === 'reused') return Object.freeze({ status: 'reused', uploadIntentId: null, source });

  const written = await putEntryContentObject(store.privateStore, {
    pathname,
    canonicalBytes: record.canonicalBytes,
    sha256: identity.sha256,
  });
  await store.runTransaction(async (transaction) => {
    await enterEntryContentBackfill(transaction);
    const completedAt = store.now();
    if (!await activatePlannedObject(transaction, {
      privateObjectId: planned.privateObjectId,
      sourceUploadIntentId: planned.lease.uploadIntentId,
      packageRecordId: record.packageRecordId,
      blobUrl: written.blobUrl,
      etag: written.etag,
      activatedAt: completedAt,
    })) {
      throw new Error(`The entry-content backfill lost planned object ${planned.privateObjectId}`);
    }
    if (!await markIntentReady(transaction, planned.lease, completedAt, {
      resolvedPrivateObjectId: planned.privateObjectId,
    })) {
      throw new Error(`The entry-content backfill upload ${planned.lease.uploadIntentId} expired`);
    }
  });
  return Object.freeze({ status: 'created', uploadIntentId: planned.lease.uploadIntentId, source });
}

/**
 * The lease of a backfill synthetic upload that planned this object and is
 * still processing before its deadline, its reservation already moved onto
 * the object; undefined for any other source upload.
 */
async function lockResumableBackfillUpload(
  transaction: WorkshopDatabaseTransaction,
  record: Readonly<{
    privateObjectId: string;
    sourceUploadIntentId: string;
    ownerProfileId: string;
    packageRecordId: string;
    environment: 'preview' | 'production';
    resourceKind: WorkshopEntryResourceKind;
  }>,
): Promise<Readonly<{ uploadIntentId: string; leaseId: string }> | undefined> {
  const [intent] = await transaction.select({
    uploadIntentId: workshopImageUploadIntents.uploadIntentId,
    leaseId: workshopImageUploadIntents.leaseId,
    createdAt: workshopImageUploadIntents.createdAt,
    uploadDeadlineAt: workshopImageUploadIntents.uploadDeadlineAt,
  }).from(workshopImageUploadIntents).where(and(
    eq(workshopImageUploadIntents.uploadIntentId, record.sourceUploadIntentId),
    eq(workshopImageUploadIntents.privateObjectId, record.privateObjectId),
    eq(workshopImageUploadIntents.ownerProfileId, record.ownerProfileId),
    eq(workshopImageUploadIntents.packageRecordId, record.packageRecordId),
    eq(workshopImageUploadIntents.environment, record.environment),
    eq(workshopImageUploadIntents.resourceKind, ENTRY_RESOURCE_KIND[record.resourceKind]),
    eq(workshopImageUploadIntents.state, 'processing'),
    eq(workshopImageUploadIntents.reservedBytes, 0),
    isNotNull(workshopImageUploadIntents.quotaReleasedAt),
    sql`${workshopImageUploadIntents.uploadDeadlineAt} > clock_timestamp()`,
  )).for('update');
  if (!intent || intent.leaseId === null || !isBackfillSyntheticIntent(intent)) return undefined;
  return { uploadIntentId: intent.uploadIntentId, leaseId: intent.leaseId };
}

/**
 * Attaches a synthetic upload once the conversion that references its object
 * commits. A late attachment leaves the intent to its scheduled expiry, which
 * keeps the now referenced object; false reports that case.
 */
export async function attachBackfillEntryContentUpload(
  transaction: WorkshopDatabaseTransaction,
  record: Readonly<{
    uploadIntentId: string;
    entryId: string;
    draftRevision: number;
    attachedAt: Date;
  }>,
): Promise<boolean> {
  const [attached] = await transaction.update(workshopImageUploadIntents).set({
    state: 'attached',
    attachmentFingerprint: createHash('sha256')
      .update(`entry-content-backfill:${record.uploadIntentId}`)
      .digest('hex'),
    attachedEntryId: entryUuid(record.entryId),
    attachedDraftRevision: record.draftRevision,
    attachedAt: record.attachedAt,
    updatedAt: record.attachedAt,
  }).where(and(
    eq(workshopImageUploadIntents.uploadIntentId, record.uploadIntentId),
    eq(workshopImageUploadIntents.state, 'ready'),
    sql`${workshopImageUploadIntents.uploadDeadlineAt} > clock_timestamp()`,
  )).returning({ uploadIntentId: workshopImageUploadIntents.uploadIntentId });
  return attached !== undefined;
}
