import 'server-only';

import {
  workshopRequestIdentity,
  type WorkshopDatabaseTransaction,
} from '@/modules/identity/server';
import { createDrizzleWorkshopTrustedPackageCatalogReadPort } from '@/modules/resolution/server';
import {
  resolveWorkshopRuntimeDatabaseConfig,
  withWorkshopDb,
} from '@/platform/database/server';

import { activeWorkshopValidationRuleset } from './active-ruleset';
import { createDrizzleWorkshopValidationPersistence } from './drizzle-persistence';
import { createPublishedWorkshopValidationCatalogPort } from './published-catalog';
import type { WorkshopValidationCatalogPort } from './catalog';
import {
  createWorkshopValidationRequestService,
  type WorkshopValidationRequestService,
} from './request-service';
import { createWorkshopValidationService } from './service';

export function createDrizzleWorkshopValidationCatalogPort():
WorkshopValidationCatalogPort<WorkshopDatabaseTransaction> {
  const trustedPackages = createDrizzleWorkshopTrustedPackageCatalogReadPort();
  return createPublishedWorkshopValidationCatalogPort(
    trustedPackages.loadTrustedPackages,
  );
}

export function createWorkshopValidationRuntime(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopValidationRequestService {
  const { environment: blobEnvironment } = resolveWorkshopRuntimeDatabaseConfig(environment);
  const service = createWorkshopValidationService<WorkshopDatabaseTransaction>({
    persistence: createDrizzleWorkshopValidationPersistence({ blobEnvironment }),
    catalog: createDrizzleWorkshopValidationCatalogPort(),
    registry: activeWorkshopValidationRuleset,
    runTransaction: (operation) => withWorkshopDb(
      (database) => database.transaction(operation),
      environment,
    ),
  });
  return createWorkshopValidationRequestService(workshopRequestIdentity, service);
}

let runtime: WorkshopValidationRequestService | undefined;

/** Runtime database and catalog clients are composed lazily for enabled requests. */
export function getWorkshopValidationRequestService(): WorkshopValidationRequestService {
  runtime ??= createWorkshopValidationRuntime();
  return runtime;
}
