import 'server-only';

import type { WorkshopValidationBindings } from '@daoyuan/validation/server/drizzle-service-dependencies';
import { readMaterializedAuthoringDraft } from '@daoyuan/editor/drafts/drizzle-draft-slices';
import { resolveWorkshopDatabaseCacheNamespace } from '#workshop/provider/database';
import { withWorkshopDb } from '@/platform/database';

/** Validation over the deployment's database, catalog cache slot and Authoring draft storage. */
export const workshopValidationBindings: WorkshopValidationBindings = Object.freeze({
  runDatabaseOperation: withWorkshopDb,
  resolveCatalogCacheNamespace: resolveWorkshopDatabaseCacheNamespace,
  readMaterializedDraft: readMaterializedAuthoringDraft,
});
