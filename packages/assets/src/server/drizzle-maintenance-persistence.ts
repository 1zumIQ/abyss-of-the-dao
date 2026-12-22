import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopImageUploadIntents,
  workshopPrivateImageObjects,
  workshopProfileUsage,
} from '@daoyuan/database/workshop/schema';
import {
  and,
  eq,
  sql,
} from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { asServerOwnedPathname } from '@daoyuan/blob/workshop';

import {
  classifyPrivateImageGc,
  lockMaintenanceLedgers,
} from './drizzle-persistence-primitives';
import { expireDrizzleWorkshopImageUpload } from './drizzle-expiry-persistence';
import type {
  WorkshopImageMaintenancePersistence,
} from './persistence';

export function createDrizzleWorkshopImageMaintenancePersistence():
WorkshopImageMaintenancePersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    expireUpload(transaction, record) {
      return runPromise(Effect.gen(function* () {
        const result = yield* expireDrizzleWorkshopImageUpload(transaction, {
          ...record,
          cause: 'deadline',
        });
        switch (result.status) {
          case 'completed':
            return Object.freeze({
              status: 'completed' as const,
              gcOutboxId: result.gcOutboxId,
            });
          case 'not_due':
            return result;
          case 'not_found':
          case 'state_conflict':
            return Object.freeze({ status: 'terminal' as const });
        }
      }));
    },

    deletePrivateImage(transaction, record, deleteBlob, now) {
      return runPromise(Effect.gen(function* () {
        const [source] = yield* awaitPort(transaction.select({
          packageRecordId: workshopPrivateImageObjects.packageRecordId,
          ownerProfileId: workshopPrivateImageObjects.ownerProfileId,
          sourceUploadIntentId: workshopPrivateImageObjects.sourceUploadIntentId,
        }).from(workshopPrivateImageObjects).where(and(
          eq(workshopPrivateImageObjects.privateObjectId, record.privateObjectId),
          eq(workshopPrivateImageObjects.environment, record.environment),
        )));
        if (!source) return { status: 'terminal' };
        const ledgers = yield* lockMaintenanceLedgers(
          transaction,
          source.packageRecordId === null ? [] : [source.packageRecordId],
          [source.ownerProfileId],
        );
        const [intent] = yield* awaitPort(transaction.select().from(workshopImageUploadIntents).where(
          eq(workshopImageUploadIntents.uploadIntentId, source.sourceUploadIntentId),
        ).for('update'));
        if (!intent) return yield* Effect.fail(new Error('Workshop private image source intent is missing'));

        // Entry content can reuse its pathname after quota release. Keep the row
        // locked through R2 deletion and confirmation so a duplicate cannot
        // delete the next object that occupies that pathname.
        const [object] = yield* awaitPort(transaction.select().from(workshopPrivateImageObjects).where(
          eq(workshopPrivateImageObjects.privateObjectId, record.privateObjectId),
        ).for('update'));
        if (!object) return { status: 'terminal' };
        const eligibility = classifyPrivateImageGc(object, intent, record);
        if (eligibility.status !== 'due') return eligibility;
        // A release already took a retained object out of its owner's quota.
        const chargedBytes = object.releaseRetainedAt === null ? object.byteLength : 0;
        const usage = ledgers.get(object.ownerProfileId);
        if (!usage || usage.unpublishedPrivateBlobBytes < chargedBytes) {
          return yield* Effect.fail(new Error('Workshop private image GC could not release its quota'));
        }

        const failure = yield* awaitPort(deleteBlob(asServerOwnedPathname(object.pathname)));
        const settledAt = now();
        const updatedAt = sql`greatest(${workshopPrivateImageObjects.updatedAt}, ${settledAt})`;
        const target = eq(workshopPrivateImageObjects.privateObjectId, object.privateObjectId);
        if (failure) {
          yield* awaitPort(transaction.update(workshopPrivateImageObjects).set({
            deleteFailureCode: 'BLOB_DELETE_FAILED',
            updatedAt,
          }).where(target));
          return { status: 'retryable', failure };
        }

        yield* awaitPort(transaction.update(workshopPrivateImageObjects).set({
          state: 'deleted',
          deletedAt: settledAt,
          deleteFailureCode: null,
          quotaReleasedAt: settledAt,
          updatedAt,
        }).where(target));
        if (chargedBytes > 0) {
          yield* awaitPort(transaction.update(workshopProfileUsage).set({
            unpublishedPrivateBlobBytes: usage.unpublishedPrivateBlobBytes - chargedBytes,
            updatedAt: settledAt,
          }).where(eq(workshopProfileUsage.profileId, object.ownerProfileId)));
        }
        return { status: 'completed' };
      }));
    },
  } satisfies WorkshopImageMaintenancePersistence<WorkshopDatabaseTransaction>);
}
