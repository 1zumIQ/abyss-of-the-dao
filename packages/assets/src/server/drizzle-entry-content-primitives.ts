import 'server-only';

import type { PackageReleaseEnvironment } from '@daoyuan/domain/mod-content/release-identity';
import { WORKSHOP_ENTRY_CONTENT_PROFILE } from '@daoyuan/domain/assets/entry-content';
import {
  WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
  type WorkshopEntryResourceKind,
} from '@daoyuan/domain/entry-content/resource';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopPrivateImageObjects,
  type WorkshopStoredEntryResourceKind,
} from '@daoyuan/database/workshop/schema';
import { and, eq, inArray } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

/** The private-resource kind each Regex/script entry kind is stored as. */
export const ENTRY_RESOURCE_KIND = Object.freeze({
  regex: 'regex_entry',
  script: 'script_entry',
} as const satisfies Record<WorkshopEntryResourceKind, WorkshopStoredEntryResourceKind>);

const ENTRY_KIND_OF_STORED = Object.freeze(Object.fromEntries(
  Object.entries(ENTRY_RESOURCE_KIND).map(([entryKind, stored]) => [stored, entryKind]),
) as Record<WorkshopStoredEntryResourceKind, WorkshopEntryResourceKind>);

export function entryKindOfStored(resourceKind: string): WorkshopEntryResourceKind {
  const entryKind = ENTRY_KIND_OF_STORED[resourceKind as WorkshopStoredEntryResourceKind];
  if (!entryKind) throw new Error(`Private resource kind ${resourceKind} is not an entry kind`);
  return entryKind;
}

const LIVE_OBJECT_STATES = ['planned', 'active', 'pending_delete'] as const;

/** Locks the package's live object holding these canonical bytes, if any. */
export const lockLiveEntryContentObject = Effect.fn('assets.lock-live-entry-content-object')(function* (
  transaction: Pick<WorkshopDatabaseTransaction, 'select'>,
  record: Readonly<{
    environment: PackageReleaseEnvironment;
    packageRecordId: string;
    resourceKind: WorkshopEntryResourceKind;
    sha256: string;
  }>,
) {
  const [existing] = yield* awaitPort(transaction
    .select()
    .from(workshopPrivateImageObjects)
    .where(and(
      eq(workshopPrivateImageObjects.environment, record.environment),
      eq(workshopPrivateImageObjects.packageRecordId, record.packageRecordId),
      eq(workshopPrivateImageObjects.resourceKind, ENTRY_RESOURCE_KIND[record.resourceKind]),
      eq(workshopPrivateImageObjects.sha256, record.sha256),
      inArray(workshopPrivateImageObjects.state, LIVE_OBJECT_STATES),
    ))
    .for('update'));
  return existing;
});

/** Plans the object an entry-content upload is about to write. */
export const insertPlannedEntryContentObject = Effect.fn('assets.insert-planned-entry-content-object')(function* (
  transaction: WorkshopDatabaseTransaction,
  record: Readonly<{
    privateObjectId: string;
    uploadIntentId: string;
    ownerProfileId: string;
    packageRecordId: string;
    environment: PackageReleaseEnvironment;
    resourceKind: WorkshopEntryResourceKind;
    pathname: string;
    blobId: string;
    sha256: string;
    byteLength: number;
    contentVersion: number;
    plannedAt: Date;
  }>,
): Effect.fn.Return<void, unknown> {
  yield* awaitPort(transaction.insert(workshopPrivateImageObjects).values({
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
  }));
});
