import 'server-only';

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
  or,
  sql,
} from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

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
