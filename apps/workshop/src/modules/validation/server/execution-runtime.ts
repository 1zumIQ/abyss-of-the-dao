import 'server-only';

import {
  packageReleaseAuthoringSnapshotCodec,
} from '@/modules/validation/domain/published-authoring-snapshot';
import {
  createDrizzleWorkshopTrustedPackageCatalogReadPort,
} from '@/modules/resolution/server/drizzle-trusted-package-catalog';
import {
  resolveWorkshopRuntimeDatabaseConfig,
} from '@/platform/database/server/runtime-config';
import {
  createWorkshopDatabaseExecutor,
  withWorkshopDb,
  type WorkshopDatabaseExecutor,
  type WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

import { activeWorkshopValidationRuleset } from './active-ruleset';
import type { WorkshopValidationCatalogPort } from './catalog';
import { createDrizzleWorkshopValidationPersistence } from './drizzle-persistence';
import { createPublishedWorkshopValidationCatalogPort } from './published-catalog';
import {
  createWorkshopValidationService,
  type WorkshopValidationService,
} from './service';

const releaseAuthoringSnapshotDecoder = Object.freeze({
  decode(persisted: unknown) {
    return packageReleaseAuthoringSnapshotCodec.decode(persisted).data;
  },
});

export function createDrizzleWorkshopValidationCatalogPort():
WorkshopValidationCatalogPort<WorkshopDatabaseTransaction> {
  const trustedPackages = createDrizzleWorkshopTrustedPackageCatalogReadPort();
  return createPublishedWorkshopValidationCatalogPort(
    trustedPackages.loadTrustedPackages,
  );
}

export function createWorkshopValidationExecutionService(
  environment: Readonly<Record<string, string | undefined>> = process.env,
  runDatabaseOperation: WorkshopDatabaseExecutor = withWorkshopDb,
): WorkshopValidationService<WorkshopDatabaseTransaction> {
  const { environment: blobEnvironment } =
    resolveWorkshopRuntimeDatabaseConfig(environment);
  return createWorkshopValidationService<WorkshopDatabaseTransaction>({
    persistence: createDrizzleWorkshopValidationPersistence({
      blobEnvironment,
      releaseAuthoringSnapshotDecoder,
    }),
    catalog: createDrizzleWorkshopValidationCatalogPort(),
    registry: activeWorkshopValidationRuleset,
    runTransaction: (operation) => runDatabaseOperation(
      (database) => database.transaction(operation),
      environment,
    ),
  });
}

export function createWorkshopValidationWorkflowExecutionService(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopValidationService<WorkshopDatabaseTransaction> {
  return createWorkshopValidationExecutionService(
    environment,
    createWorkshopDatabaseExecutor(),
  );
}

let executionService:
WorkshopValidationService<WorkshopDatabaseTransaction> | undefined;

export function getWorkshopValidationExecutionService():
WorkshopValidationService<WorkshopDatabaseTransaction> {
  executionService ??= createWorkshopValidationExecutionService();
  return executionService;
}
