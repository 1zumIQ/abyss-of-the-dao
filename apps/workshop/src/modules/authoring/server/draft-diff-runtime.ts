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

function createWorkshopAuthoringDraftDiffRuntime(
  requestIdentity: WorkshopReadOnlyRequestIdentity<WorkshopDatabaseTransaction>,
): ReturnType<typeof createWorkshopAuthoringDraftDiffRequestService> {
  const service = createWorkshopAuthoringDraftDiffService({
    persistence: createDrizzleWorkshopAuthoringCurrentDraftSourcePersistence(),
    baseline: createDrizzleWorkshopContentDiffBaselinePort(),
  });
  return createWorkshopAuthoringDraftDiffRequestService(requestIdentity, service);
}

let runtime:
  ReturnType<typeof createWorkshopAuthoringDraftDiffRequestService> | undefined;

export function getWorkshopAuthoringDraftDiffRequestService(
  requestIdentity: WorkshopReadOnlyRequestIdentity<WorkshopDatabaseTransaction>,
): ReturnType<typeof createWorkshopAuthoringDraftDiffRequestService> {
  runtime ??= createWorkshopAuthoringDraftDiffRuntime(requestIdentity);
  return runtime;
}
