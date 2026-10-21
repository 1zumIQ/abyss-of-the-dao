import 'server-only';

import {
  packageReleaseAuthoringSnapshotCodec,
} from '@/modules/validation/domain/published-authoring-snapshot';
import {
  resolveWorkshopRuntimeDatabaseConfig,
} from '@/platform/database/server/runtime-config';
import {
  withWorkshopDb,
  type WorkshopDatabaseExecutor,
  type WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

import { createDrizzleWorkshopValidationCatalogPort } from './drizzle-catalog';
import { createDrizzleWorkshopValidationPersistence } from './drizzle-persistence';
import type { CreateWorkshopValidationRequestOperationsOptions } from './service';

const releaseAuthoringSnapshotDecoder = Object.freeze({
  decode(persisted: unknown) {
    return packageReleaseAuthoringSnapshotCodec.decode(persisted).data;
  },
});

/** Shared Drizzle adapters; callers choose which ruleset capability to add. */
export function createDrizzleWorkshopValidationServiceDependencies(
  environment: Readonly<Record<string, string | undefined>>,
  runDatabaseOperation: WorkshopDatabaseExecutor = withWorkshopDb,
): Omit<
  CreateWorkshopValidationRequestOperationsOptions<WorkshopDatabaseTransaction>,
  'registry'
> {
  const { environment: blobEnvironment } =
    resolveWorkshopRuntimeDatabaseConfig(environment);
  return Object.freeze({
    persistence: createDrizzleWorkshopValidationPersistence({
      blobEnvironment,
      releaseAuthoringSnapshotDecoder,
    }),
    catalog: createDrizzleWorkshopValidationCatalogPort(environment),
    runTransaction: (operation) => runDatabaseOperation(
      (database) => database.transaction(operation),
      environment,
    ),
  });
}
