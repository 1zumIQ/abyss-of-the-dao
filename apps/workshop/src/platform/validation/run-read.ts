import 'server-only';

import { createWorkshopValidationRunReader } from '@daoyuan/validation/server/run-read';
import { drizzleDraftAdmission } from '@daoyuan/editor/authoring/server/drizzle-draft-admission';

import { workshopValidationCatalog } from './catalog';

/** Author-visible Validation runs projected against the current trusted catalog and Draft. */
export const readCurrentWorkshopValidationRun = createWorkshopValidationRunReader(
  workshopValidationCatalog,
  drizzleDraftAdmission,
);
