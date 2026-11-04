import 'server-only';

import { createEntryContentResolver } from '@daoyuan/assets/server/entry-content-read-operations';
import { createDrizzleWorkshopReviewReadOperations } from '@daoyuan/review/server/read-operations';
import { createWorkshopBlobReadPlatform } from '#workshop/provider/blob-read';
import { workshopValidationCatalog } from '@/platform/validation/catalog';

export const workshopReviewReadOperations = createDrizzleWorkshopReviewReadOperations({
  catalog: workshopValidationCatalog,
  // The raw entry read materializes a Regex/script body from the submission's
  // own private resources; the store is bound per read.
  entryContent: (packageRecordId) => createEntryContentResolver({
    privateStore: createWorkshopBlobReadPlatform().privateStore,
    packageRecordId,
  }),
});
