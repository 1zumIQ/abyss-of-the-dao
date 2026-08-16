import 'server-only';

import {
  createRetiredWorkshopMaintenanceHandler,
} from '../../_lib/transport';

export type WorkshopAssetMaintenanceHandlerDependencies = Readonly<{
  environment: Readonly<Record<string, string | undefined>>;
}>;

export function createWorkshopAssetMaintenanceHttpHandlers(
  dependencies: WorkshopAssetMaintenanceHandlerDependencies,
) {
  return Object.freeze({
    runMaintenance: createRetiredWorkshopMaintenanceHandler(
      dependencies.environment,
    ),
  });
}
