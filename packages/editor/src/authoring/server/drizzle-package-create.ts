import 'server-only';

import type { CreatedPackageDraft } from '@daoyuan/editor/authoring/domain';
import {
  hasWorkshopPackageMutationCapability,
  WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES,
} from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopAuthoringDrafts,
  workshopPackageCreationIntents,
  workshopPackageVersionWorkflows,
} from '@daoyuan/database/workshop/schema';
import { workshopPackageEntryIdentities, workshopPackages } from '@daoyuan/database/workshop/schema';
import {
  workshopProfileUsage,
} from '@daoyuan/database/workshop/schema';
import {
  workshopUnpublishedQuotaAllocations,
} from '@daoyuan/database/workshop/schema';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { awaitPort, inTransaction } from '@daoyuan/effect-kit/ports';

import type {
  CreatePackageDraftRecord,
  PersistenceFailure,
  PersistenceResult,
} from './persistence';
import { lockAndReadWorkshopCreationReplay } from './drizzle-creation-replay';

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
    const replay = yield* lockAndReadWorkshopCreationReplay(
      savepoint,
      actor.profileId,
      record.clientRequestId,
    );
    if (replay) {
      if (replay.commandHash !== record.creationCommandHash) {
        return failure('CREATE_REQUEST_CONFLICT');
      }
      if (replay.disposition === 'discarded') return failure('PACKAGE_NOT_FOUND');
      if (replay.baseReleaseId !== null || replay.baseVersion !== null) {
        throw new Error('Workshop initial package creation replay has next-version lineage');
      }
      if (
        replay.deletedAt !== null
        || !hasWorkshopPackageMutationCapability(
          actor,
          replay.packageType,
          replay.ownerProfileId,
          'edit_owned_mod',
        )
      ) {
        return failure('PACKAGE_NOT_FOUND');
      }
      return {
        ok: true as const,
        value: {
          packageRecordId: replay.packageRecordId,
          packageId: replay.packageId,
          workItemId: replay.workItemId,
          draftId: replay.draftId,
          revision: 0 as const,
        },
      };
    }
    const encodedDraft = typeof record.encodedDraft === 'function'
      ? (yield* awaitPort(record.encodedDraft()))
      : record.encodedDraft;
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
      ownerProfileId: record.type === 'mod' ? actor.profileId : null,
      publisherId: record.type === 'mod' ? actor.publisherId : null,
      createdByProfileId: actor.profileId,
    }).returning({ packageId: workshopPackages.packageId }));
    if (!createdPackage?.packageId) {
      throw new Error('Workshop package insert did not return its generated identity');
    }

    const initialEntryIds = Object.keys(encodedDraft.envelope.data.entries);
    if (initialEntryIds.length > 0) {
      yield* awaitPort(savepoint.insert(workshopPackageEntryIdentities).values(initialEntryIds.map((entryId) => ({
        entryId: entryId.slice('entry_'.length),
        packageRecordId: record.packageRecordId,
      }))));
    }

    if (record.type === 'mod') {
      const [usage] = yield* awaitPort(savepoint
        .select({ unpublishedContentBytes: workshopProfileUsage.unpublishedContentBytes })
        .from(workshopProfileUsage)
        .where(eq(workshopProfileUsage.profileId, actor.profileId))
        .for('update'));
      // A declared failure rolls the savepoint back and is answered below; a throw would be a defect.
      if (!usage) return yield* Effect.fail(new PackageDraftCreationRollback('PROFILE_USAGE_NOT_FOUND'));

      const nextUnpublishedContentBytes = usage.unpublishedContentBytes
        + encodedDraft.payloadBytes;
      if (nextUnpublishedContentBytes > WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES) {
        return yield* Effect.fail(new PackageDraftCreationRollback('MUTABLE_DRAFT_QUOTA_EXCEEDED'));
      }
    }

    yield* awaitPort(savepoint.insert(workshopPackageVersionWorkflows).values({
      workItemId: record.workItemId,
      packageRecordId: record.packageRecordId,
      status: 'draft',
      createdByProfileId: actor.profileId,
    }));
    yield* awaitPort(savepoint.insert(workshopAuthoringDrafts).values({
      draftId: record.draftId,
      workItemId: record.workItemId,
      revision: 0,
      contentEnvelope: encodedDraft.envelope,
      contentHash: encodedDraft.contentHash,
      payloadBytes: encodedDraft.payloadBytes,
      baseContentHash: encodedDraft.contentHash,
      basePayloadBytes: encodedDraft.payloadBytes,
      createdByProfileId: actor.profileId,
      updatedByProfileId: actor.profileId,
    }));
    yield* awaitPort(savepoint.insert(workshopPackageCreationIntents).values({
      createdByProfileId: actor.profileId,
      clientRequestId: record.clientRequestId,
      commandHash: record.creationCommandHash,
      packageRecordId: record.packageRecordId,
      workItemId: record.workItemId,
    }));
    yield* awaitPort(savepoint.insert(workshopUnpublishedQuotaAllocations).values({
      packageRecordId: record.packageRecordId,
      workItemId: record.workItemId,
      contentOwnerProfileId: record.type === 'mod' ? actor.profileId : null,
      contentBytes: record.type === 'mod' ? encodedDraft.payloadBytes : 0,
    }));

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
