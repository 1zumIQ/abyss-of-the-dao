import 'server-only';

import {
  createVercelBlobPlatform,
} from '@/platform/blob/server/vercel-blob-adapter';
import {
  withWorkshopDb,
  type WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

import { createDrizzleWorkshopPublicationPersistence } from './drizzle-persistence';
import {
  createPublicationCryptoPort,
  createWorkshopPublicationService,
  type WorkshopPublicationAdministrationService,
  type WorkshopPublicationAdministrationMutationService,
  type WorkshopPublicationDispatchService,
  type WorkshopPublicationStepService,
} from './service';
import {
  resolveWorkshopPublicationRuntimeComponents,
  type WorkshopPublicationPlanSelection,
} from './runtime-configuration';
export type {
  WorkshopPublicationPlanSelection,
} from './runtime-configuration';

export type WorkshopPublicationRuntime = Readonly<{
  stepService: WorkshopPublicationStepService;
  dispatchService: WorkshopPublicationDispatchService;
  administrationService: WorkshopPublicationAdministrationService;
  administrationMutationService:
    WorkshopPublicationAdministrationMutationService<WorkshopDatabaseTransaction>;
  /** Safe approval-time selection; contains no token, key bytes, or connection string. */
  planSelection: WorkshopPublicationPlanSelection;
}>;

export function createWorkshopPublicationRuntime(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopPublicationRuntime {
  const {
    blob,
    signing,
    planSelection,
  } = resolveWorkshopPublicationRuntimeComponents(environment);

  const services = createWorkshopPublicationService<WorkshopDatabaseTransaction>({
    persistence: createDrizzleWorkshopPublicationPersistence(),
    runTransaction: (operation) => withWorkshopDb(
      (workshopDatabase) => workshopDatabase.transaction(operation),
      environment,
    ),
    blobPlatform: createVercelBlobPlatform(blob),
    crypto: createPublicationCryptoPort(signing),
  });
  return Object.freeze({ ...services, planSelection });
}

let runtime: WorkshopPublicationRuntime | undefined;

/** Secrets and remote clients are composed only after an enabled runtime path is reached. */
export function getWorkshopPublicationRuntime(): WorkshopPublicationRuntime {
  runtime ??= createWorkshopPublicationRuntime();
  return runtime;
}

export function getWorkshopPublicationWorkflowStepService(): WorkshopPublicationStepService {
  return getWorkshopPublicationRuntime().stepService;
}

export {
  createWorkshopPublicationCleanupRuntime,
  getWorkshopPublicationCleanupService,
} from './cleanup-runtime';
