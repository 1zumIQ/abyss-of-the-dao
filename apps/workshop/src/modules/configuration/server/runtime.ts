import 'server-only';

import {
  workshopRequestIdentity,
  type WorkshopDatabaseTransaction,
} from '@/modules/identity/server';
import {
  createDrizzleWorkshopTrustedPackageCatalogReadPort,
  createPublishedWorkshopTrustedCatalogLoader,
} from '@/modules/resolution/server';
import { withWorkshopDb } from '@/platform/database/server';

import { createDrizzleWorkshopConfigurationRepository } from './drizzle-repository';
import { createDrizzleWorkshopConfigurationPresentationPort } from './drizzle-presentation';
import {
  createWorkshopConfigurationRequestService,
  type WorkshopConfigurationRequestService,
} from './request-service';
import { createWorkshopConfigurationService } from './service';

export function createWorkshopConfigurationRuntime(): WorkshopConfigurationRequestService {
  const packages = createDrizzleWorkshopTrustedPackageCatalogReadPort();
  const readCatalog = createPublishedWorkshopTrustedCatalogLoader(packages);
  const service = createWorkshopConfigurationService<WorkshopDatabaseTransaction>({
    repository: createDrizzleWorkshopConfigurationRepository(),
    catalog: { readCurrent: readCatalog },
    presentation: createDrizzleWorkshopConfigurationPresentationPort(),
  });
  return createWorkshopConfigurationRequestService(workshopRequestIdentity, service, {
    runReadTransaction: (operation, environment) => withWorkshopDb(
      (database) => database.transaction(operation),
      environment,
    ),
  });
}

let runtime: WorkshopConfigurationRequestService | undefined;

export function getWorkshopConfigurationRequestService(): WorkshopConfigurationRequestService {
  runtime ??= createWorkshopConfigurationRuntime();
  return runtime;
}
