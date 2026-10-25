import 'server-only';

import {
  packageReleaseAuthoringSnapshotCodec,
} from '@daoyuan/domain/submission/published-authoring-snapshot';
import { resolveWorkshopRuntimeDatabaseConfig } from '@/platform/database';
import { withWorkshopDb } from '@/platform/database';
import type { WorkshopDatabaseExecutor, WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import { createDrizzleWorkshopValidationCatalogPort } from './drizzle-catalog';
import { createDrizzleWorkshopValidationPersistence } from './drizzle-persistence';
import type { CreateWorkshopValidationRequestOperationsOptions } from './service';

const releaseAuthoringSnapshotDecoder = Object.freeze({
  decode(persisted: unknown) {
    return packageReleaseAuthoringSnapshotCodec.decode(persisted).data;
  },
});

/** Shared Drizzle adapters; callers choose which ruleset capability to add. */
export function createDrizzleValidationPorts(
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
