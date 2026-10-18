import 'server-only';

import {
  registryContentBaseUrlSchema,
} from '@/modules/registry/domain/snapshot-common';
import {
  resolveWorkshopRuntimeDatabaseConfig,
} from '@/platform/database/server/runtime-config';
import {
  withWorkshopDb,
  type WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

import { loadPublishedWorkshopRegistryCardCatalog } from './card-catalog';
import { createDrizzleWorkshopRegistryPersistence } from './drizzle-persistence';
import {
  createWorkshopRegistryService,
  type WorkshopRegistryPublicationReadPort,
  type WorkshopRegistryService,
} from './service';
export type { WorkshopRegistryService } from './service';

export function createWorkshopRegistryRuntime(
  publication: WorkshopRegistryPublicationReadPort,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopRegistryService {
  const databaseConfig = resolveWorkshopRuntimeDatabaseConfig(environment);
  const publicOrigin = registryContentBaseUrlSchema.parse(
    `${environment.DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN}/`,
  ).slice(0, -1);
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
    publication,
  });
}
