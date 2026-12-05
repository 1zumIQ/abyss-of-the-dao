import 'server-only';

import { createDrizzleWorkshopValidationCatalogPort } from '@daoyuan/validation/server/drizzle-catalog';
import { createWorkshopValidationRunReader } from '@daoyuan/validation/server/run-read';
import { drizzleDraftAdmission } from '@daoyuan/editor/authoring/server/drizzle-draft-admission';
import { resolveWorkshopDatabaseCacheNamespace } from '#workshop/provider/database';

/** Author-visible Validation runs projected against the current trusted catalog and Draft. */
export const readCurrentWorkshopValidationRun = createWorkshopValidationRunReader(
  createDrizzleWorkshopValidationCatalogPort(resolveWorkshopDatabaseCacheNamespace),
  drizzleDraftAdmission,
);
