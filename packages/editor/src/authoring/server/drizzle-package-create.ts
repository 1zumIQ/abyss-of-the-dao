import 'server-only';

import type { CreatedPackageDraft } from '@daoyuan/editor/authoring/domain/contracts';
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

function rollbackPackageDraftCreation(code: PersistenceFailure['code']): never {
  throw new PackageDraftCreationRollback(code);
}

export async function persistWorkshopPackageDraft(
  transaction: WorkshopDatabaseTransaction,
  record: CreatePackageDraftRecord,
): Promise<PersistenceResult<CreatedPackageDraft>> {
  const { actor } = record;
  try {
    return await transaction.transaction(async (savepoint) => {
      const replay = await lockAndReadWorkshopCreationReplay(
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
        ? await record.encodedDraft()
        : record.encodedDraft;
      /*
       * Package deletion locks package -> usage. Insert first here as well: the
       * uncommitted package row and slug unique-index entry establish the same
       * package/slug serialization boundary before this mutation locks usage.
       */
      const [createdPackage] = await savepoint.insert(workshopPackages).values({
        packageRecordId: record.packageRecordId,
        type: record.type,
        authoringMode: record.authoringMode ?? 'full',
        slug: record.slug,
        ownerProfileId: record.type === 'mod' ? actor.profileId : null,
        publisherId: record.type === 'mod' ? actor.publisherId : null,
        createdByProfileId: actor.profileId,
      }).returning({ packageId: workshopPackages.packageId });
      if (!createdPackage?.packageId) {
        throw new Error('Workshop package insert did not return its generated identity');
      }

      const initialEntryIds = Object.keys(encodedDraft.envelope.data.entries);
      if (initialEntryIds.length > 0) {
        await savepoint.insert(workshopPackageEntryIdentities).values(initialEntryIds.map((entryId) => ({
          entryId: entryId.slice('entry_'.length),
          packageRecordId: record.packageRecordId,
        })));
      }

      if (record.type === 'mod') {
        const [usage] = await savepoint
          .select({ unpublishedContentBytes: workshopProfileUsage.unpublishedContentBytes })
          .from(workshopProfileUsage)
          .where(eq(workshopProfileUsage.profileId, actor.profileId))
          .for('update');
        if (!usage) rollbackPackageDraftCreation('PROFILE_USAGE_NOT_FOUND');

        const nextUnpublishedContentBytes = usage.unpublishedContentBytes
          + encodedDraft.payloadBytes;
        if (nextUnpublishedContentBytes > WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES) {
          rollbackPackageDraftCreation('MUTABLE_DRAFT_QUOTA_EXCEEDED');
        }
      }

      await savepoint.insert(workshopPackageVersionWorkflows).values({
        workItemId: record.workItemId,
        packageRecordId: record.packageRecordId,
        status: 'draft',
        createdByProfileId: actor.profileId,
      });
      await savepoint.insert(workshopAuthoringDrafts).values({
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
      });
      await savepoint.insert(workshopPackageCreationIntents).values({
        createdByProfileId: actor.profileId,
        clientRequestId: record.clientRequestId,
        commandHash: record.creationCommandHash,
        packageRecordId: record.packageRecordId,
        workItemId: record.workItemId,
      });
      await savepoint.insert(workshopUnpublishedQuotaAllocations).values({
        packageRecordId: record.packageRecordId,
        workItemId: record.workItemId,
        contentOwnerProfileId: record.type === 'mod' ? actor.profileId : null,
        contentBytes: record.type === 'mod' ? encodedDraft.payloadBytes : 0,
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
    });
  } catch (error) {
    if (error instanceof PackageDraftCreationRollback) return failure(error.code);
    throw error;
  }
}
