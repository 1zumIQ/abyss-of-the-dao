import 'server-only';

import type { CreatedPackageDraft } from '@/modules/authoring/domain/contracts';
import { WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES } from '@/modules/identity/domain';
import type { WorkshopDatabaseTransaction } from '@/platform/database/contract';
import {
  workshopAuthoringDrafts,
  workshopPackageVersionWorkflows,
} from '@/platform/database/schema/authoring';
import { workshopPackages } from '@/platform/database/schema/packages';
import {
  workshopProfileUsage,
} from '@/platform/database/schema/profiles';
import {
  workshopUnpublishedQuotaAllocations,
} from '@/platform/database/schema/quota';
import { eq } from 'drizzle-orm';

import type {
  CreatePackageDraftRecord,
  PersistenceFailure,
  PersistenceResult,
} from './persistence';

const failure = (code: PersistenceFailure['code']): PersistenceFailure => ({ ok: false, code });

class PackageDraftCreationRollback extends Error {
  constructor(readonly code: PersistenceFailure['code']) {
    super(`Workshop package Draft creation rolled back: ${code}`);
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
  const { actor, encodedDraft } = record;
  try {
    return await transaction.transaction(async (savepoint) => {
      /*
       * Package deletion locks package -> usage. Insert first here as well: the
       * uncommitted package row and slug unique-index entry establish the same
       * package/slug serialization boundary before this mutation locks usage.
       */
      const [createdPackage] = await savepoint.insert(workshopPackages).values({
        packageRecordId: record.packageRecordId,
        type: record.type,
        slug: record.slug,
        ownerProfileId: record.type === 'mod' ? actor.profileId : null,
        publisherId: record.type === 'mod' ? actor.publisherId : null,
        createdByProfileId: actor.profileId,
      }).returning({ packageId: workshopPackages.packageId });
      if (!createdPackage?.packageId) {
        throw new Error('Workshop package insert did not return its generated identity');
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
