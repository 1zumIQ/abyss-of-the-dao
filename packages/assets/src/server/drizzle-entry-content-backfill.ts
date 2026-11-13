import 'server-only';

import { createHash } from 'node:crypto';

import {
  buildPrivateEntryContentBlobPathname,
  type WorkshopBlobStorePort,
} from '@daoyuan/blob/workshop';
import { scheduleAssetExpiryCleanup } from '@daoyuan/database/workshop/cleanup-outbox';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  WORKSHOP_STORED_ENTRY_RESOURCE_KINDS,
  workshopImageUploadIntents,
  workshopPrivateImageObjects,
  workshopProfileUsage,
} from '@daoyuan/database/workshop/schema';
import { WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES } from '@daoyuan/domain/assets';
import {
  WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
  type EntryContentSourceV1,
  type WorkshopEntryResourceKind,
} from '@daoyuan/domain/entry-content/resource';
import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm';

import {
  ENTRY_RESOURCE_KIND,
  entryUuid,
  insertPlannedEntryContentObject,
} from './drizzle-entry-content-primitives';
import {
  activatePlannedObject,
  lockMaintenanceLedgers,
  markIntentReady,
  transferIntentReservation,
} from './drizzle-persistence-primitives';
import { putEntryContentObject } from './entry-content-object';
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
 * Stores a package's distinct Regex/script bodies through the upload lifecycle: a
 * synthetic intent owned by the package's newest Draft with its expiry
 * handoff, a planned object charged to the owner, serial verified R2 writes and
 * activation. Planning and activation each share one transaction per package.
 * Soft-deleted packages convert too. The caller supplies the canonical bytes'
 * already-computed SHA-256; this typed maintenance path does not hash them again.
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
export async function storeBackfillEntryContentResources(
  store: EntryContentBackfillStore,
  record: Readonly<{
    packageRecordId: string;
    ownerProfileId: string;
    draftId: string;
    resources: readonly Readonly<{
      type: WorkshopEntryResourceKind;
      canonicalBytes: Uint8Array;
      sha256: string;
      contentVersion: number;
    }>[];
  }>,
): Promise<readonly StoredBackfillEntryContent[]> {
  if (record.resources.length === 0) return [];
  const resources = record.resources.map((resource) => ({
    ...resource,
    blobId: `sha256:${resource.sha256}`,
    byteLength: resource.canonicalBytes.byteLength,
    pathname: buildPrivateEntryContentBlobPathname({ packageRecordId: record.packageRecordId, sha256: resource.sha256 }),
  }));
  const planned = await store.runTransaction(async (transaction) => {
    await enterEntryContentBackfill(transaction);
    const ledgers = await lockMaintenanceLedgers(transaction, [record.packageRecordId], [record.ownerProfileId]);
    const usage = ledgers.get(record.ownerProfileId);
    if (!usage) throw new Error('The package owner has no usage ledger');
    let unpublishedBytes = usage.unpublishedPrivateBlobBytes;
    const live = new Map((await transaction.select().from(workshopPrivateImageObjects).where(and(
      eq(workshopPrivateImageObjects.environment, store.environment),
      eq(workshopPrivateImageObjects.packageRecordId, record.packageRecordId),
      inArray(workshopPrivateImageObjects.resourceKind, WORKSHOP_STORED_ENTRY_RESOURCE_KINDS),
      inArray(workshopPrivateImageObjects.sha256, resources.map((resource) => resource.sha256)),
      inArray(workshopPrivateImageObjects.state, ['planned', 'active', 'pending_delete']),
    )).for('update')).map((object) => [`${object.resourceKind}:${object.sha256}`, object]));
    const planned: {
      resource: (typeof resources)[number];
      privateObjectId: string;
      lease: Readonly<{ uploadIntentId: string; leaseId: string }> | null;
    }[] = [];
    for (const resource of resources) {
      const existing = live.get(`${ENTRY_RESOURCE_KIND[resource.type]}:${resource.sha256}`);
      if (existing) {
        if (existing.state === 'active' && existing.quotaReleasedAt === null) {
          planned.push({ resource, privateObjectId: existing.privateObjectId, lease: null });
          continue;
        }
        if (existing.state === 'planned' && existing.quotaReleasedAt === null && existing.pathname === resource.pathname) {
          const lease = await lockResumableBackfillUpload(transaction, {
            privateObjectId: existing.privateObjectId,
            sourceUploadIntentId: existing.sourceUploadIntentId,
            ownerProfileId: record.ownerProfileId,
            packageRecordId: record.packageRecordId,
            environment: store.environment,
            resourceKind: resource.type,
          });
          if (lease) {
            planned.push({ resource, privateObjectId: existing.privateObjectId, lease });
            continue;
          }
        }
        throw new Error(`Entry-content object ${existing.privateObjectId} is busy (${existing.state})`);
      }
      const chargedBytes = unpublishedBytes + usage.privateBlobReservedBytes;
      if (chargedBytes + resource.byteLength > WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES) {
        throw new EntryContentBackfillCapacityError(record.ownerProfileId, chargedBytes, resource.byteLength);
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
        resourceKind: ENTRY_RESOURCE_KIND[resource.type],
        state: 'processing',
        declaredByteLength: resource.byteLength,
        declaredMediaType: WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
        reservedBytes: resource.byteLength,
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
        resourceKind: resource.type,
        pathname: resource.pathname,
        blobId: resource.blobId,
        sha256: resource.sha256,
        byteLength: resource.byteLength,
        contentVersion: resource.contentVersion,
        plannedAt: createdAt,
      });
      unpublishedBytes += resource.byteLength;
      await transaction.update(workshopProfileUsage).set({
        unpublishedPrivateBlobBytes: unpublishedBytes,
        updatedAt: createdAt,
      }).where(eq(workshopProfileUsage.profileId, record.ownerProfileId));
      if (!await transferIntentReservation(transaction, lease, createdAt)) {
        throw new Error('The entry-content backfill lost its reservation transfer');
      }
      planned.push({ resource, privateObjectId, lease });
    }
    return planned;
  });

  const writes: (Omit<(typeof planned)[number], 'lease'> & {
    lease: Readonly<{ uploadIntentId: string; leaseId: string }>;
    written: Awaited<ReturnType<typeof putEntryContentObject>>;
  })[] = [];
  for (const item of planned) {
    if (!item.lease) continue;
    const written = await putEntryContentObject(store.privateStore, {
      pathname: item.resource.pathname,
      canonicalBytes: item.resource.canonicalBytes,
      sha256: item.resource.sha256,
    });
    writes.push({ ...item, lease: item.lease, written });
  }
  if (writes.length > 0) await store.runTransaction(async (transaction) => {
    await enterEntryContentBackfill(transaction);
    const completedAt = store.now();
    for (const item of writes) {
      if (!await activatePlannedObject(transaction, {
        privateObjectId: item.privateObjectId,
        sourceUploadIntentId: item.lease.uploadIntentId,
        packageRecordId: record.packageRecordId,
        blobUrl: item.written.blobUrl,
        etag: item.written.etag,
        activatedAt: completedAt,
      })) {
        throw new Error(`The entry-content backfill lost planned object ${item.privateObjectId}`);
      }
      if (!await markIntentReady(transaction, item.lease, completedAt, {
        resolvedPrivateObjectId: item.privateObjectId,
      })) {
        throw new Error(`The entry-content backfill upload ${item.lease.uploadIntentId} expired`);
      }
    }
  });
  return planned.map(({ resource, privateObjectId, lease }) => ({
    status: lease ? 'created' : 'reused',
    uploadIntentId: lease?.uploadIntentId ?? null,
    source: { privateObjectId, blobId: resource.blobId, byteLength: resource.byteLength },
  }));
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
 * Attaches the package's synthetic uploads in one write once references exist.
 * Late attachments stay ready for scheduled expiry, which keeps referenced objects.
 */
export async function attachBackfillEntryContentUploads(
  transaction: WorkshopDatabaseTransaction,
  records: readonly Readonly<{
    uploadIntentId: string;
    entryId: string;
    draftRevision: number;
  }>[],
  attachedAt: Date,
): Promise<void> {
  if (records.length === 0) return;
  const values = records.map((record) => {
    const fingerprint = createHash('sha256').update(`entry-content-backfill:${record.uploadIntentId}`).digest('hex');
    return sql`(${record.uploadIntentId}::uuid, ${entryUuid(record.entryId)}::uuid, ${record.draftRevision}::bigint, ${fingerprint}::text)`;
  });
  await transaction.execute(sql`
    update ${workshopImageUploadIntents} as intent
    set state = 'attached', attachment_fingerprint = attachment.fingerprint,
      attached_entry_id = attachment.entry_id, attached_draft_revision = attachment.revision,
      attached_at = ${attachedAt}, updated_at = ${attachedAt}
    from (values ${sql.join(values, sql`, `)}) as attachment(upload_intent_id, entry_id, revision, fingerprint)
    where intent.upload_intent_id = attachment.upload_intent_id
      and intent.state = 'ready' and intent.upload_deadline_at > clock_timestamp()
  `);
}
