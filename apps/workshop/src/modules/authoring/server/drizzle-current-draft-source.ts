import 'server-only';

import { and, eq, isNull } from 'drizzle-orm';

import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import {
  readMaterializedAuthoringDraft,
} from '@/modules/content/server/drizzle-draft-slices';
import {
  workshopAuthoringDrafts,
  workshopPackages,
  workshopPackageVersionWorkflows,
} from '@/platform/database/schema';

import {
  WorkshopAuthoringCurrentDraftSourceIntegrityError,
  type WorkshopAuthoringCurrentDraftSourcePersistence,
} from './current-draft-source';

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
        baseContentHash: workshopAuthoringDrafts.baseContentHash,
        basePayloadBytes: workshopAuthoringDrafts.basePayloadBytes,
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
        const decoded = await readMaterializedAuthoringDraft(transaction, row);
        return Object.freeze({
          draftId: row.draftId,
          revision: row.revision,
          packageRecordId: row.packageRecordId,
          packageId: row.packageId,
          packageType: row.packageType,
          ownerProfileId: row.ownerProfileId,
          baseReleaseId: row.baseReleaseId,
          draft: decoded.data,
        });
      } catch (error) {
        if (error instanceof WorkshopAuthoringCurrentDraftSourceIntegrityError) throw error;
        throw new WorkshopAuthoringCurrentDraftSourceIntegrityError({ cause: error });
      }
    },
  });
}
