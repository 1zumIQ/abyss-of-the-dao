import 'server-only';

import {
  workshopRequestIdentity,
  type WorkshopDatabaseTransaction,
} from '@/modules/identity/server';
import {
  resolveWorkshopRuntimeDatabaseConfig,
  withWorkshopDb,
} from '@/platform/database/server';

import { activeWorkshopValidationRuleset } from './active-ruleset';
import { createDrizzleWorkshopValidationPersistence } from './drizzle-persistence';
import { createPublishedWorkshopValidationCatalogPort } from './published-catalog';
import {
  createWorkshopValidationRequestService,
  type WorkshopValidationRequestService,
} from './request-service';
import { createWorkshopValidationService } from './service';

export function createWorkshopValidationRuntime(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopValidationRequestService {
  const { environment: blobEnvironment } = resolveWorkshopRuntimeDatabaseConfig(environment);
  const service = createWorkshopValidationService<WorkshopDatabaseTransaction>({
    persistence: createDrizzleWorkshopValidationPersistence({ blobEnvironment }),
    catalog: createPublishedWorkshopValidationCatalogPort(),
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
