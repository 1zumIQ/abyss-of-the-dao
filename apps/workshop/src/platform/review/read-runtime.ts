import 'server-only';

import { createDrizzleWorkshopReviewReadOperations } from '@daoyuan/review/server/read-operations';
import { workshopValidationCatalog } from '@/platform/validation/catalog';

export const workshopReviewReadOperations = createDrizzleWorkshopReviewReadOperations({
  catalog: workshopValidationCatalog,
  // Only raw entry reads need Blob; keep DB-only reads outside its static closure.
  entryContent: async (packageRecordId) => {
    const [{ createEntryContentResolver }, { createWorkshopBlobReadPlatform }] = await Promise.all([
      import('@daoyuan/assets/server/entry-content-read-operations'),
      import('#workshop/provider/blob-read'),
    ]);
    return createEntryContentResolver({
      privateStore: createWorkshopBlobReadPlatform().privateStore,
      packageRecordId,
    });
  },
});
