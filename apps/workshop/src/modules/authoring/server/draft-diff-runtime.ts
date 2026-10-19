import 'server-only';

import {
  createDrizzleWorkshopContentDiffBaselinePort,
} from '@/modules/content-diff/server/drizzle-baseline';
import type {
  WorkshopReadOnlyRequestIdentity,
} from '@/modules/identity/server/request-actor';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

import {
  createWorkshopAuthoringDraftDiffRequestService,
  createWorkshopAuthoringDraftDiffService,
} from './draft-diff';
import {
  createDrizzleWorkshopAuthoringCurrentDraftSourcePersistence,
} from './drizzle-current-draft-source';

/** Composes adapters; the caller owning the identity owns any lazy cache. */
export function createWorkshopAuthoringDraftDiffRuntime(
  requestIdentity: WorkshopReadOnlyRequestIdentity<WorkshopDatabaseTransaction>,
): ReturnType<typeof createWorkshopAuthoringDraftDiffRequestService> {
  const service = createWorkshopAuthoringDraftDiffService({
    persistence: createDrizzleWorkshopAuthoringCurrentDraftSourcePersistence(),
    baseline: createDrizzleWorkshopContentDiffBaselinePort(),
  });
  return createWorkshopAuthoringDraftDiffRequestService(requestIdentity, service);
}
