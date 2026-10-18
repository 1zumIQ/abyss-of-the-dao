import 'server-only';

import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';

import type { WorkshopAuthoringDraftDiffPersistence } from './draft-diff';
import {
  createDrizzleWorkshopAuthoringCurrentDraftSourcePersistence,
} from './drizzle-current-draft-source';

export function createDrizzleWorkshopAuthoringDraftDiffPersistence():
WorkshopAuthoringDraftDiffPersistence<WorkshopDatabaseTransaction> {
  const currentDrafts = createDrizzleWorkshopAuthoringCurrentDraftSourcePersistence();
  return Object.freeze({
    readDraftDiffSource: (
      transaction: WorkshopDatabaseTransaction,
      draftId: string,
    ) => (
      currentDrafts.readCurrentDraftSource(transaction, draftId)
    ),
  });
}
