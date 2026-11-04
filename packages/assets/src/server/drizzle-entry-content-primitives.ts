import 'server-only';

import { WORKSHOP_ENTRY_CONTENT_PROFILE } from '@daoyuan/domain/assets/entry-content';
import {
  WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
  type WorkshopEntryResourceKind,
} from '@daoyuan/domain/entry-content/resource';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { workshopImageUploadIntents, workshopPrivateImageObjects } from '@daoyuan/database/workshop/schema';
import { and, eq, inArray, ne } from 'drizzle-orm';

/** The private-resource kind each Regex/script entry kind is stored as. */
export const ENTRY_RESOURCE_KIND = Object.freeze({
  regex: 'regex_entry',
  script: 'script_entry',
} as const satisfies Record<WorkshopEntryResourceKind, string>);

export type StoredEntryResourceKind = (typeof ENTRY_RESOURCE_KIND)[WorkshopEntryResourceKind];

export const STORED_ENTRY_RESOURCE_KINDS = Object.freeze(
  Object.values(ENTRY_RESOURCE_KIND),
) as readonly StoredEntryResourceKind[];

const ENTRY_KIND_OF_STORED = Object.freeze(Object.fromEntries(
  Object.entries(ENTRY_RESOURCE_KIND).map(([entryKind, stored]) => [stored, entryKind]),
) as Record<StoredEntryResourceKind, WorkshopEntryResourceKind>);

export function entryKindOfStored(resourceKind: string): WorkshopEntryResourceKind {
  const entryKind = ENTRY_KIND_OF_STORED[resourceKind as StoredEntryResourceKind];
  if (!entryKind) throw new Error(`Private resource kind ${resourceKind} is not an entry kind`);
  return entryKind;
}

/** Reference rows key entries by the UUID part of their `entry_<uuid>` id. */
export function entryUuid(entryId: string): string {
  return entryId.slice('entry_'.length);
}

const LIVE_OBJECT_STATES = ['planned', 'active', 'pending_delete'] as const;

/**
 * Whether a ready upload other than `exceptUploadIntentId` resolves to this
 * object: it may still attach, so an unreferenced object it holds must not
 * enter GC. Its own expiry settles the object later. Callers hold the object
 * row lock, which upload resolution also takes, so the answer cannot go stale.
 */
export async function entryContentObjectHeldByReadyUpload(
  transaction: WorkshopDatabaseTransaction,
  privateObjectId: string,
  exceptUploadIntentId?: string,
): Promise<boolean> {
  const [held] = await transaction
    .select({ uploadIntentId: workshopImageUploadIntents.uploadIntentId })
    .from(workshopImageUploadIntents)
    .where(and(
      eq(workshopImageUploadIntents.resolvedPrivateObjectId, privateObjectId),
      eq(workshopImageUploadIntents.state, 'ready'),
      exceptUploadIntentId === undefined
        ? undefined
        : ne(workshopImageUploadIntents.uploadIntentId, exceptUploadIntentId),
    ))
    .limit(1);
  return held !== undefined;
}

/** Locks the package's live object holding these canonical bytes, if any. */
export async function lockLiveEntryContentObject(
  transaction: WorkshopDatabaseTransaction,
  record: Readonly<{
    environment: 'preview' | 'production';
    packageRecordId: string;
    resourceKind: WorkshopEntryResourceKind;
    sha256: string;
  }>,
) {
  const [existing] = await transaction
    .select()
    .from(workshopPrivateImageObjects)
    .where(and(
      eq(workshopPrivateImageObjects.environment, record.environment),
      eq(workshopPrivateImageObjects.packageRecordId, record.packageRecordId),
      eq(workshopPrivateImageObjects.resourceKind, ENTRY_RESOURCE_KIND[record.resourceKind]),
      eq(workshopPrivateImageObjects.sha256, record.sha256),
      inArray(workshopPrivateImageObjects.state, LIVE_OBJECT_STATES),
    ))
    .for('update');
  return existing;
}

/** Plans the object an entry-content upload is about to write. */
export async function insertPlannedEntryContentObject(
  transaction: WorkshopDatabaseTransaction,
  record: Readonly<{
    privateObjectId: string;
    uploadIntentId: string;
    ownerProfileId: string;
    packageRecordId: string;
    environment: 'preview' | 'production';
    resourceKind: WorkshopEntryResourceKind;
    pathname: string;
    blobId: string;
    sha256: string;
    byteLength: number;
    contentVersion: number;
    plannedAt: Date;
  }>,
): Promise<void> {
  await transaction.insert(workshopPrivateImageObjects).values({
    privateObjectId: record.privateObjectId,
    sourceUploadIntentId: record.uploadIntentId,
    ownerProfileId: record.ownerProfileId,
    packageRecordId: record.packageRecordId,
    environment: record.environment,
    resourceKind: ENTRY_RESOURCE_KIND[record.resourceKind],
    state: 'planned',
    pathname: record.pathname,
    blobId: record.blobId,
    sha256: record.sha256,
    mimeType: WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
    normalizerVersion: WORKSHOP_ENTRY_CONTENT_PROFILE,
    byteLength: record.byteLength,
    entryContentVersion: record.contentVersion,
    createdAt: record.plannedAt,
    updatedAt: record.plannedAt,
  });
}
