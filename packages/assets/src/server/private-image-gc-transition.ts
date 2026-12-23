import 'server-only';

import { scheduleAssetGcCleanup } from '@daoyuan/database/workshop/cleanup-outbox';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopImageUploadIntents,
  workshopPrivateImageObjects,
} from '@daoyuan/database/workshop/schema';
import {
  and,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  ne,
  not,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

const holdingUpload = alias(workshopImageUploadIntents, 'holding_upload');

/**
 * Whether a ready upload other than `exceptUploadIntentId` resolved to the
 * object of the enclosing query and may still attach it, so the object must
 * not enter GC while unreferenced. The upload's own expiry settles the object
 * later; one whose package or Draft is gone can no longer attach. A mutation
 * must already hold the object row lock, which upload resolution also takes,
 * so that its answer cannot go stale. An upload resolves only within its own
 * package, so the package, which is indexed, narrows the lookup.
 */
export function privateObjectHeldByReadyUpload(
  transaction: Pick<WorkshopDatabaseTransaction, 'select'>,
  exceptUploadIntentId?: string,
): SQL {
  return exists(transaction.select({ value: sql`1` }).from(holdingUpload).where(and(
    eq(holdingUpload.resolvedPrivateObjectId, workshopPrivateImageObjects.privateObjectId),
    eq(holdingUpload.packageRecordId, workshopPrivateImageObjects.packageRecordId),
    eq(holdingUpload.state, 'ready'),
    isNotNull(holdingUpload.draftId),
    exceptUploadIntentId === undefined
      ? undefined
      : ne(holdingUpload.uploadIntentId, exceptUploadIntentId),
  )));
}

/**
 * Moves an object nothing holds to pending deletion, or returns null. The
 * caller holds the object row lock.
 */
export const transitionDisposablePrivateImageToPendingDelete = Effect.fn('assets.transition-disposable-private-image-to-pending-delete')(function* (
  transaction: WorkshopDatabaseTransaction,
  privateObjectId: string,
  transitionedAt: Date,
): Effect.fn.Return<Readonly<{ privateObjectId: string; pendingDeleteAt: Date }> | null, unknown> {
  const [transitioned] = yield* awaitPort(transaction.update(workshopPrivateImageObjects).set({
    state: 'pending_delete',
    pendingDeleteAt: sql`coalesce(${workshopPrivateImageObjects.unreferencedAt}, ${transitionedAt})`,
    updatedAt: sql`greatest(${workshopPrivateImageObjects.updatedAt}, ${transitionedAt})`,
  }).where(and(
    eq(workshopPrivateImageObjects.privateObjectId, privateObjectId),
    eq(workshopPrivateImageObjects.referenceCount, 0),
    isNull(workshopPrivateImageObjects.quotaReleasedAt),
    not(privateObjectHeldByReadyUpload(transaction)),
    exists(transaction.select({ value: sql`1` }).from(
      workshopImageUploadIntents,
    ).where(and(
      eq(
        workshopImageUploadIntents.uploadIntentId,
        workshopPrivateImageObjects.sourceUploadIntentId,
      ),
      or(
        inArray(workshopImageUploadIntents.state, ['attached', 'failed', 'expired']),
        isNull(workshopImageUploadIntents.packageRecordId),
        isNull(workshopImageUploadIntents.draftId),
      ),
    ))),
    or(
      eq(workshopPrivateImageObjects.state, 'planned'),
      and(
        eq(workshopPrivateImageObjects.state, 'active'),
        isNotNull(workshopPrivateImageObjects.unreferencedAt),
      ),
    ),
  )).returning({
    privateObjectId: workshopPrivateImageObjects.privateObjectId,
    pendingDeleteAt: workshopPrivateImageObjects.pendingDeleteAt,
  }));
  if (!transitioned?.pendingDeleteAt) return null;
  return Object.freeze({
    privateObjectId: transitioned.privateObjectId,
    pendingDeleteAt: transitioned.pendingDeleteAt,
  });
});

/**
 * Moves an object nothing holds to pending deletion and schedules its GC in
 * the same transaction, or returns null when something still holds it.
 */
export const enqueueDisposablePrivateObjectGc = Effect.fn('assets.enqueue-disposable-private-object-gc')(function* (
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{ privateObjectId: string; transitionedAt: Date; outboxId: string }>,
) {
  const pendingDelete = yield* transitionDisposablePrivateImageToPendingDelete(
    transaction,
    input.privateObjectId,
    input.transitionedAt,
  );
  if (!pendingDelete) return null;
  return yield* awaitPort(scheduleAssetGcCleanup(transaction, {
    outboxId: input.outboxId,
    privateObjectId: pendingDelete.privateObjectId,
    availableAt: pendingDelete.pendingDeleteAt,
  }));
});
