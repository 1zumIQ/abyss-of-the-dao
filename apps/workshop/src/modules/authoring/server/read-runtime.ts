import 'server-only';

import type {
  WorkshopReadOnlyRequestIdentity,
} from '@/modules/identity/server/request-actor';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

import { createDrizzleWorkshopAuthoringReadModel } from './drizzle-read-model';
import {
  createWorkshopAuthoringReadModelRequestService,
} from './read-model-request-service';

function createWorkshopAuthoringReadRuntime(
  requestIdentity: WorkshopReadOnlyRequestIdentity<WorkshopDatabaseTransaction>,
): ReturnType<typeof createWorkshopAuthoringReadModelRequestService> {
  return createWorkshopAuthoringReadModelRequestService(
    requestIdentity,
    createDrizzleWorkshopAuthoringReadModel(),
  );
}

let runtime:
  ReturnType<typeof createWorkshopAuthoringReadModelRequestService> | undefined;

export function getWorkshopAuthoringReadRequestService(
  requestIdentity: WorkshopReadOnlyRequestIdentity<WorkshopDatabaseTransaction>,
): ReturnType<typeof createWorkshopAuthoringReadModelRequestService> {
  runtime ??= createWorkshopAuthoringReadRuntime(requestIdentity);
  return runtime;
}
