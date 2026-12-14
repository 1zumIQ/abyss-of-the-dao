import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';

import type { WorkshopAssetDraftPort } from './draft-port';
import { reserveUploadIntent, success } from './drizzle-persistence-primitives';
import type { WorkshopImageUploadPersistence } from './persistence';

export function createDrizzleWorkshopImageUploadPersistence(
  drafts: WorkshopAssetDraftPort,
): WorkshopImageUploadPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    beginUpload(transaction, record) {
      return runPromise(Effect.gen(function* () {
        const reserved = yield* reserveUploadIntent(transaction, drafts, {
          ...record,
          resourceKind: 'image',
        });
        if (!reserved.ok) return reserved;
        return success(Object.freeze({
          intent: Object.freeze({
            uploadIntentId: reserved.value.row.uploadIntentId,
            privateObjectId: reserved.value.row.privateObjectId,
            ownerProfileId: reserved.value.row.ownerProfileId,
            packageRecordId: reserved.value.packageRecordId,
            draftId: record.draftId,
            environment: record.environment,
            declaredByteLength: record.declaredByteLength,
            declaredMediaType: record.declaredMediaType,
            reservedBytes: record.reservedBytes,
            uploadDeadlineAt: reserved.value.row.uploadDeadlineAt,
          }),
          expiryOutboxId: reserved.value.expiryOutboxId,
        }));
      }));
    },
  } satisfies WorkshopImageUploadPersistence<WorkshopDatabaseTransaction>);
}
