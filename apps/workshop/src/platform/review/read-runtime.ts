import 'server-only';

import { createDrizzleWorkshopValidationCatalogPort } from '@daoyuan/validation/server/drizzle-catalog';
import { resolveWorkshopDatabaseCacheNamespace } from '#workshop/provider/database';
import { createDrizzleWorkshopReviewReadOperations } from '@daoyuan/review/server/read-operations';

export const workshopReviewReadOperations = createDrizzleWorkshopReviewReadOperations(
  createDrizzleWorkshopValidationCatalogPort(resolveWorkshopDatabaseCacheNamespace),
);
