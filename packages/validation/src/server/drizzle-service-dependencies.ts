import 'server-only';

import {
  packageReleaseAuthoringSnapshotCodec,
} from '@daoyuan/domain/submission/published-authoring-snapshot';
import {
  resolveWorkshopDatabaseEnvironment,
  type WorkshopDatabaseExecutor,
  type WorkshopDatabaseTransaction,
} from '@daoyuan/database/workshop/contract';

import {
  createDrizzleWorkshopValidationCatalogPort,
  type WorkshopValidationCatalogCacheNamespace,
} from './drizzle-catalog';
import { createDrizzleWorkshopValidationPersistence } from './drizzle-persistence';
import type { ValidationDraftReader } from './drizzle-persistence/shared';
import type { CreateWorkshopValidationRequestOperationsOptions } from './service';

const releaseAuthoringSnapshotDecoder = Object.freeze({
  decode(persisted: unknown) {
    return packageReleaseAuthoringSnapshotCodec.decode(persisted).data;
  },
});

/** The configured database, catalog cache and Authoring draft reader Validation runs over. */
export type WorkshopValidationBindings = Readonly<{
  runDatabaseOperation: WorkshopDatabaseExecutor;
  resolveCatalogCacheNamespace: WorkshopValidationCatalogCacheNamespace;
  readMaterializedDraft: ValidationDraftReader;
}>;

/** Shared Drizzle adapters; callers choose which ruleset capability to add. */
export function createDrizzleValidationPorts(
  environment: Readonly<Record<string, string | undefined>>,
  bindings: WorkshopValidationBindings,
): Omit<
  CreateWorkshopValidationRequestOperationsOptions<WorkshopDatabaseTransaction>,
  'registry'
> {
  const blobEnvironment = resolveWorkshopDatabaseEnvironment(environment);
  return Object.freeze({
    persistence: createDrizzleWorkshopValidationPersistence({
      blobEnvironment,
      releaseAuthoringSnapshotDecoder,
      readMaterializedDraft: bindings.readMaterializedDraft,
    }),
    catalog: createDrizzleWorkshopValidationCatalogPort(
      bindings.resolveCatalogCacheNamespace,
      environment,
    ),
    runTransaction: (operation) => bindings.runDatabaseOperation(
      (database) => database.transaction(operation),
      environment,
    ),
  });
}
