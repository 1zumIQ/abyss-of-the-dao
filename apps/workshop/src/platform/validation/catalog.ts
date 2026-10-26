import 'server-only';

import { createDrizzleWorkshopValidationCatalogPort } from '@daoyuan/validation/server/drizzle-catalog';
import { resolveWorkshopDatabaseCacheNamespace } from '#workshop/provider/database';

/** The trusted validation catalog over the deployment database's cache namespace. */
export const workshopValidationCatalog = createDrizzleWorkshopValidationCatalogPort(
  resolveWorkshopDatabaseCacheNamespace,
);
