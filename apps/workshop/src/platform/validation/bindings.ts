import 'server-only';

import type { WorkshopValidationBindings } from '@daoyuan/validation/server/drizzle-service-dependencies';
import { drizzleDraftAdmission } from '@daoyuan/editor/authoring/server/drizzle-draft-admission';
import { resolveWorkshopDatabaseCacheNamespace } from '#workshop/provider/database';
import { withWorkshopDb } from '@/platform/database';

/** Validation over the deployment's database, catalog cache slot and Authoring's Draft admission. */
export const workshopValidationBindings: WorkshopValidationBindings = Object.freeze({
  runDatabaseOperation: withWorkshopDb,
  resolveCatalogCacheNamespace: resolveWorkshopDatabaseCacheNamespace,
  drafts: drizzleDraftAdmission,
});
