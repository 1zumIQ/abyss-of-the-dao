import 'server-only';

import { createDrizzleWorkshopValidationCatalogPort } from '@daoyuan/validation/server/drizzle-catalog';
import { createWorkshopValidationRunReader } from '@daoyuan/validation/server/run-read';
import { resolveWorkshopDatabaseCacheNamespace } from '#workshop/provider/database';

/** Author-visible Validation runs projected against the current trusted catalog. */
export const readCurrentWorkshopValidationRun = createWorkshopValidationRunReader(
  createDrizzleWorkshopValidationCatalogPort(resolveWorkshopDatabaseCacheNamespace),
);
