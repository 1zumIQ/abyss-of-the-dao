import 'server-only';

import { and, eq, isNull } from 'drizzle-orm';

import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import {
  workshopAuthoringDrafts,
  workshopPackages,
  workshopPackageVersionWorkflows,
} from '@/platform/database/schema';

import {
  WorkshopAuthoringCurrentDraftSourceIntegrityError,
  type WorkshopAuthoringCurrentDraftSourcePersistence,
} from './current-draft-source';
import { decodeAuthoringDraftFromStorage } from '@/modules/content/server';

export function createDrizzleWorkshopAuthoringCurrentDraftSourcePersistence():
WorkshopAuthoringCurrentDraftSourcePersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    async readCurrentDraftSource(
      transaction: WorkshopDatabaseTransaction,
      draftId: string,
    ) {
      const [row] = await transaction.select({
        draftId: workshopAuthoringDrafts.draftId,
        revision: workshopAuthoringDrafts.revision,
        contentEnvelope: workshopAuthoringDrafts.contentEnvelope,
        contentHash: workshopAuthoringDrafts.contentHash,
        payloadBytes: workshopAuthoringDrafts.payloadBytes,
        packageRecordId: workshopPackages.packageRecordId,
        packageId: workshopPackages.packageId,
        packageType: workshopPackages.type,
        ownerProfileId: workshopPackages.ownerProfileId,
        baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
      }).from(workshopAuthoringDrafts).innerJoin(
        workshopPackageVersionWorkflows,
        eq(
          workshopPackageVersionWorkflows.workItemId,
          workshopAuthoringDrafts.workItemId,
        ),
      ).innerJoin(
        workshopPackages,
        eq(
          workshopPackages.packageRecordId,
          workshopPackageVersionWorkflows.packageRecordId,
        ),
      ).where(and(
        eq(workshopAuthoringDrafts.draftId, draftId),
        isNull(workshopPackages.deletedAt),
      )).limit(1);
      if (!row) return null;
      if (row.packageId === null) {
        throw new WorkshopAuthoringCurrentDraftSourceIntegrityError();
      }
      try {
        return Object.freeze({
          draftId: row.draftId,
          revision: row.revision,
          packageRecordId: row.packageRecordId,
          packageId: row.packageId,
          packageType: row.packageType,
          ownerProfileId: row.ownerProfileId,
          baseReleaseId: row.baseReleaseId,
          draft: decodeAuthoringDraftFromStorage(row.contentEnvelope, {
            contentHash: row.contentHash,
            payloadBytes: row.payloadBytes,
          }).data,
        });
      } catch (error) {
        if (error instanceof WorkshopAuthoringCurrentDraftSourceIntegrityError) throw error;
        throw new WorkshopAuthoringCurrentDraftSourceIntegrityError({ cause: error });
      }
    },
  });
}
