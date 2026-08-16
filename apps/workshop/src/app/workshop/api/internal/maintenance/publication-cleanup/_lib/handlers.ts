import 'server-only';

import {
  createRetiredWorkshopMaintenanceHandler,
} from '../../_lib/transport';

export type WorkshopPublicationCleanupMaintenanceHandlerDependencies = Readonly<{
  environment: Readonly<Record<string, string | undefined>>;
}>;

export function createWorkshopPublicationCleanupMaintenanceHttpHandlers(
  dependencies: WorkshopPublicationCleanupMaintenanceHandlerDependencies,
) {
  return Object.freeze({
    runMaintenance: createRetiredWorkshopMaintenanceHandler(
      dependencies.environment,
    ),
  });
}
