import 'server-only';

import { publicationPublicOriginSchema } from '@/modules/publication/domain';
import type { WorkshopDatabaseTransaction } from '@/platform/database/server';
import {
  resolveWorkshopRuntimeDatabaseConfig,
  withWorkshopDb,
} from '@/platform/database/server';

import { loadPublishedWorkshopRegistryCardCatalog } from './card-catalog';
import { createDrizzleWorkshopRegistryPersistence } from './drizzle-persistence';
import {
  createWorkshopRegistryService,
  type WorkshopRegistryService,
} from './service';

export function createWorkshopRegistryRuntime(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopRegistryService {
  const databaseConfig = resolveWorkshopRuntimeDatabaseConfig(environment);
  const publicOrigin = publicationPublicOriginSchema.parse(
    environment.DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN,
  );
  return createWorkshopRegistryService<WorkshopDatabaseTransaction>({
    persistence: createDrizzleWorkshopRegistryPersistence(),
    runRead: (operation) => withWorkshopDb(
      (database) => database.transaction(operation, {
        isolationLevel: 'repeatable read',
        accessMode: 'read only',
      }),
      environment,
    ),
    loadCardCatalog: loadPublishedWorkshopRegistryCardCatalog,
    expectedEnvironment: databaseConfig.environment,
    publicOrigin,
  });
}

let runtime: WorkshopRegistryService | undefined;

/** Resolves environment and opens database sessions only for enabled Registry requests. */
export function getWorkshopRegistryService(): WorkshopRegistryService {
  runtime ??= createWorkshopRegistryRuntime();
  return runtime;
}
