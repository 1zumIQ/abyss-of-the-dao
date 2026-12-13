import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { scheduleAssetGcCleanup } from '@daoyuan/database/workshop/cleanup-outbox';
import {
  workshopDraftEntryContentReferences,
  workshopImageUploadIntents,
  workshopPrivateImageObjects,
  workshopProfileUsage,
  workshopReleaseEntryContentReferences,
  workshopSubmissionEntryContentReferences,
  workshopValidationSnapshotEntryContentReferences,
} from '@daoyuan/database/workshop/schema';
import type { EntryContentSourceV1, WorkshopEntryResourceKind } from '@daoyuan/domain/entry-content/resource';
import {
  and,
  asc,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  sql,
} from 'drizzle-orm';
import { v7 as uuidV7 } from 'uuid';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { ENTRY_RESOURCE_KIND, entryUuid } from './drizzle-entry-content-primitives';
import { lockUsageLedgers } from './drizzle-persistence-primitives';
import { transitionDisposablePrivateImageToPendingDelete } from './private-image-gc-transition';

/** One entry's resource binding, as an owner's references record it. */
export type EntryContentBinding = Readonly<{
  type: WorkshopEntryResourceKind;
  source: Pick<EntryContentSourceV1, 'privateObjectId' | 'blobId'>;
}>;

export type EntryContentBindings = ReadonlyMap<string, EntryContentBinding>;

export function entryContentReferenceRows(packageRecordId: string, bindings: Iterable<readonly [string, EntryContentBinding]>) {
  return [...bindings].map(([entryId, binding]) => ({
    entryId: entryUuid(entryId),
    packageRecordId,
    privateObjectId: binding.source.privateObjectId,
    blobId: binding.source.blobId,
    resourceKind: ENTRY_RESOURCE_KIND[binding.type],
  }));
}

function sameBinding(left: EntryContentBinding | undefined, right: EntryContentBinding | undefined): boolean {
  return left !== undefined && right !== undefined
    && left.type === right.type
    && left.source.privateObjectId === right.source.privateObjectId
    && left.source.blobId === right.source.blobId;
}

/**
 * Moves objects whose last reference was just removed into the existing GC
 * lifecycle and schedules their cleanup in the same transaction. An object
 * another owner still references keeps its count and is left alone.
 */
export const scheduleReleasedEntryContentObjects = Effect.fn('assets.schedule-released-entry-content-objects')(function* (
  transaction: WorkshopDatabaseTransaction,
  privateObjectIds: Iterable<string>,
): Effect.fn.Return<readonly string[], unknown> {
  const outboxIds: string[] = [];
  const ids = [...new Set(privateObjectIds)];
  if (ids.length === 0) return outboxIds;
  const objects = yield* awaitPort(transaction.select({
    privateObjectId: workshopPrivateImageObjects.privateObjectId,
    unreferencedAt: workshopPrivateImageObjects.unreferencedAt,
  }).from(workshopPrivateImageObjects)
    .where(and(
      inArray(workshopPrivateImageObjects.privateObjectId, ids),
      eq(workshopPrivateImageObjects.state, 'active'),
      eq(workshopPrivateImageObjects.referenceCount, 0),
      isNotNull(workshopPrivateImageObjects.unreferencedAt),
    ))
    .orderBy(asc(workshopPrivateImageObjects.privateObjectId))
    .for('update'));
  if (objects.length === 0) return outboxIds;
  // Read after taking the object locks, which upload resolution also takes: a
  // ready upload resolved to an object may still attach it.
  const held = new Set((yield* awaitPort(transaction
    .select({ privateObjectId: workshopImageUploadIntents.resolvedPrivateObjectId })
    .from(workshopImageUploadIntents)
    .where(and(
      inArray(
        workshopImageUploadIntents.resolvedPrivateObjectId,
        objects.map(({ privateObjectId }) => privateObjectId),
      ),
      eq(workshopImageUploadIntents.state, 'ready'),
    )))).map(({ privateObjectId }) => privateObjectId));
  for (const object of objects) {
    const { privateObjectId } = object;
    if (held.has(privateObjectId)) continue;
    const pendingDelete = yield* transitionDisposablePrivateImageToPendingDelete(
      transaction,
      privateObjectId,
      object.unreferencedAt!,
    );
    if (!pendingDelete) continue;
    const scheduled = yield* awaitPort(scheduleAssetGcCleanup(transaction, {
      outboxId: uuidV7(),
      privateObjectId: pendingDelete.privateObjectId,
      availableAt: pendingDelete.pendingDeleteAt,
    }));
    if (scheduled.created) outboxIds.push(scheduled.outboxId);
  }
  return Object.freeze(outboxIds);
});

/**
 * Brings a Draft's references to its effective bindings: base and slices are
 * storage details, so only the aggregate's current bindings retain objects.
 * Unchanged bindings are untouched; triggers maintain the counts.
 */
export const syncDraftEntryContentReferences = Effect.fn('assets.sync-draft-entry-content-references')(function* (
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{
    draftId: string;
    packageRecordId: string;
    before: EntryContentBindings;
    after: EntryContentBindings;
  }>,
): Effect.fn.Return<readonly string[], unknown> {
  const removed = [...input.before].filter(([entryId, binding]) => !sameBinding(binding, input.after.get(entryId)));
  const added = [...input.after].filter(([entryId, binding]) => !sameBinding(binding, input.before.get(entryId)));
  if (removed.length === 0 && added.length === 0) return Object.freeze([]);
  if (removed.length > 0) {
    yield* awaitPort(transaction.delete(workshopDraftEntryContentReferences).where(and(
      eq(workshopDraftEntryContentReferences.draftId, input.draftId),
      inArray(workshopDraftEntryContentReferences.entryId, removed.map(([entryId]) => entryUuid(entryId))),
    )));
  }
  if (added.length > 0) {
    yield* awaitPort(transaction.insert(workshopDraftEntryContentReferences).values(
      entryContentReferenceRows(input.packageRecordId, added).map((row) => ({ ...row, draftId: input.draftId })),
    ));
  }
  return yield* scheduleReleasedEntryContentObjects(transaction, removed.map(([, binding]) => binding.source.privateObjectId));
});

export type FrozenEntryContentOwner =
  | Readonly<{ kind: 'validation_snapshot'; snapshotId: string }>
  | Readonly<{ kind: 'submission'; submissionId: string }>
  | Readonly<{ kind: 'release'; releaseId: string }>;

/** Records the bindings a frozen owner retains under its own retention rules. */
export const insertFrozenEntryContentReferences = Effect.fn('assets.insert-frozen-entry-content-references')(function* (
  transaction: WorkshopDatabaseTransaction,
  owner: FrozenEntryContentOwner,
  packageRecordId: string,
  bindings: EntryContentBindings,
): Effect.fn.Return<void, unknown> {
  if (bindings.size === 0) return;
  const rows = entryContentReferenceRows(packageRecordId, bindings);
  switch (owner.kind) {
    case 'validation_snapshot':
      yield* awaitPort(transaction.insert(workshopValidationSnapshotEntryContentReferences)
        .values(rows.map((row) => ({ ...row, snapshotId: owner.snapshotId }))));
      return;
    case 'submission':
      yield* awaitPort(transaction.insert(workshopSubmissionEntryContentReferences)
        .values(rows.map((row) => ({ ...row, submissionId: owner.submissionId }))));
      return;
    case 'release':
      yield* awaitPort(transaction.insert(workshopReleaseEntryContentReferences)
        .values(rows.map((row) => ({ ...row, releaseId: owner.releaseId }))));
  }
});

/**
 * A formal release takes over the Regex/script objects of its package that
 * releases reference: each object leaves its owner's private quota once, the
 * first time, and the platform retains it from then on. A Draft that reuses
 * it later is charged nothing. The caller holds the package lock and has
 * recorded the release's references in this transaction.
 */
export const retainReleasedEntryContentObjects = Effect.fn('assets.retain-released-entry-content-objects')(function* (
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{ packageRecordId: string; retainedAt: Date }>,
): Effect.fn.Return<void, unknown> {
  const releasedByThePackage = exists(transaction.select({ value: sql`1` }).from(
    workshopReleaseEntryContentReferences,
  ).where(and(
    eq(
      workshopReleaseEntryContentReferences.privateObjectId,
      workshopPrivateImageObjects.privateObjectId,
    ),
    eq(workshopReleaseEntryContentReferences.packageRecordId, input.packageRecordId),
  )));
  const unretained = and(
    eq(workshopPrivateImageObjects.packageRecordId, input.packageRecordId),
    eq(workshopPrivateImageObjects.state, 'active'),
    isNull(workshopPrivateImageObjects.quotaReleasedAt),
    isNull(workshopPrivateImageObjects.releaseRetainedAt),
    releasedByThePackage,
  );
  const owners = yield* awaitPort(transaction.selectDistinct({
    ownerProfileId: workshopPrivateImageObjects.ownerProfileId,
  }).from(workshopPrivateImageObjects).where(unretained));
  if (owners.length === 0) return;

  const ledgers = yield* lockUsageLedgers(
    transaction,
    owners.map(({ ownerProfileId }) => ownerProfileId),
  );
  const retained = yield* awaitPort(transaction.update(workshopPrivateImageObjects).set({
    releaseRetainedAt: sql`greatest(${workshopPrivateImageObjects.createdAt}, ${input.retainedAt})`,
    updatedAt: sql`greatest(${workshopPrivateImageObjects.updatedAt}, ${input.retainedAt})`,
  }).where(unretained).returning({
    ownerProfileId: workshopPrivateImageObjects.ownerProfileId,
    byteLength: workshopPrivateImageObjects.byteLength,
  }));

  const creditedBytes = new Map<string, number>();
  for (const { ownerProfileId, byteLength } of retained) {
    creditedBytes.set(ownerProfileId, (creditedBytes.get(ownerProfileId) ?? 0) + byteLength);
  }
  for (const [ownerProfileId, bytes] of creditedBytes) {
    const usage = ledgers.get(ownerProfileId);
    if (!usage || usage.unpublishedPrivateBlobBytes < bytes) {
      return yield* Effect.fail(new Error('Workshop released entry content could not leave its owner quota'));
    }
    yield* awaitPort(transaction.update(workshopProfileUsage).set({
      unpublishedPrivateBlobBytes: usage.unpublishedPrivateBlobBytes - bytes,
      updatedAt: sql`greatest(${workshopProfileUsage.updatedAt}, ${input.retainedAt})`,
    }).where(eq(workshopProfileUsage.profileId, ownerProfileId)));
  }
});
