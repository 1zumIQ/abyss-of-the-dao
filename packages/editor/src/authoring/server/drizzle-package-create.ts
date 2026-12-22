import 'server-only';

import { workshopEntryUuid } from '@daoyuan/content/workshop-identity';
import type { CreatedPackageDraft } from '@daoyuan/editor/authoring/domain';
import { WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { workshopPackageEntryIdentities, workshopPackages } from '@daoyuan/database/workshop/schema';
import * as Effect from 'effect/Effect';
import { awaitPort, inTransaction } from '@daoyuan/effect-kit/ports';

import type {
  CreatePackageDraftRecord,
  PersistenceFailure,
  PersistenceResult,
} from './persistence';
import { replayWorkshopCreation } from './drizzle-creation-replay';
import { insertCreatedDraft } from './drizzle-initial-draft';
import { lockWorkshopProfileUsage } from './drizzle-package-usage-lock';

const failure = (code: PersistenceFailure['code']): PersistenceFailure => ({ ok: false, code });

class PackageDraftCreationRollback extends Error {
  constructor(readonly code: PersistenceFailure['code'], options?: ErrorOptions) {
    super(`Workshop package Draft creation rolled back: ${code}`, options);
    this.name = 'PackageDraftCreationRollback';
  }
}

export const persistWorkshopPackageDraft = Effect.fn('editor.persist-workshop-package-draft')(function* (
  transaction: WorkshopDatabaseTransaction,
  record: CreatePackageDraftRecord,
): Effect.fn.Return<PersistenceResult<CreatedPackageDraft>, unknown> {
  const { actor } = record;
  return yield* inTransaction(transaction, (savepoint) => Effect.gen(function* () {
    const replay = yield* replayWorkshopCreation(savepoint, record);
    if (replay) {
      if (!replay.ok) return replay;
      const { created, lineage } = replay.value;
      if (lineage.baseReleaseId !== null || lineage.baseVersion !== null) {
        throw new Error('Workshop initial package creation replay has next-version lineage');
      }
      return { ok: true as const, value: created };
    }
    const encodedDraft = typeof record.encodedDraft === 'function'
      ? record.encodedDraft()
      : record.encodedDraft;
    const ownerProfileId = record.type === 'mod' ? actor.profileId : null;
    /*
     * Package deletion locks package -> usage. Insert first here as well: the
     * uncommitted package row and slug unique-index entry establish the same
     * package/slug serialization boundary before this mutation locks usage.
     */
    const [createdPackage] = yield* awaitPort(savepoint.insert(workshopPackages).values({
      packageRecordId: record.packageRecordId,
      type: record.type,
      authoringMode: record.authoringMode ?? 'full',
      slug: record.slug,
      ownerProfileId,
      publisherId: record.type === 'mod' ? actor.publisherId : null,
      createdByProfileId: actor.profileId,
    }).returning({ packageId: workshopPackages.packageId }));
    if (!createdPackage?.packageId) {
      throw new Error('Workshop package insert did not return its generated identity');
    }

    const initialEntryIds = Object.keys(encodedDraft.envelope.data.entries);
    if (initialEntryIds.length > 0) {
      yield* awaitPort(savepoint.insert(workshopPackageEntryIdentities).values(initialEntryIds.map((entryId) => ({
        entryId: workshopEntryUuid(entryId),
        packageRecordId: record.packageRecordId,
      }))));
    }

    if (record.type === 'mod') {
      const usage = yield* lockWorkshopProfileUsage(savepoint, actor.profileId);
      // A declared failure rolls the savepoint back and is answered below; a throw would be a defect.
      if (!usage) return yield* Effect.fail(new PackageDraftCreationRollback('PROFILE_USAGE_NOT_FOUND'));

      const nextUnpublishedContentBytes = usage.unpublishedContentBytes
        + encodedDraft.payloadBytes;
      if (nextUnpublishedContentBytes > WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES) {
        return yield* Effect.fail(new PackageDraftCreationRollback('MUTABLE_DRAFT_QUOTA_EXCEEDED'));
      }
    }

    yield* insertCreatedDraft(savepoint, {
      ...record,
      target: { packageRecordId: record.packageRecordId, packageType: record.type, ownerProfileId },
      baseReleaseId: null,
      profileId: actor.profileId,
      encodedDraft,
    });

    return {
      ok: true as const,
      value: {
        packageRecordId: record.packageRecordId,
        packageId: createdPackage.packageId,
        workItemId: record.workItemId,
        draftId: record.draftId,
        revision: 0 as const,
      },
    };
  })).pipe(Effect.catchIf(
    (error): error is PackageDraftCreationRollback => error instanceof PackageDraftCreationRollback,
    (error) => Effect.succeed(failure(error.code)),
  ));
});
