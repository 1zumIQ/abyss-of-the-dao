import 'server-only';

import {
  createWorkshopBlobPlatform,
} from '#workshop/provider/blob';
import { withWorkshopDb } from '@/platform/database';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type {
  WorkshopPublicationWorkflowStepService,
} from '@daoyuan/publication/domain';

import { createDrizzleWorkshopPublicationPersistence } from './drizzle-persistence';
import {
  createPublicationCryptoPort,
  createWorkshopPublicationStepService,
} from './service';
import {
  resolveWorkshopPublicationRuntimeComponents,
} from './runtime-configuration';

function createWorkshopPublicationWorkflowStepRuntime(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopPublicationWorkflowStepService {
  const {
    blob,
    signing,
  } = resolveWorkshopPublicationRuntimeComponents(environment);

  return createWorkshopPublicationStepService<WorkshopDatabaseTransaction>({
    persistence: createDrizzleWorkshopPublicationPersistence(),
    runTransaction: (operation) => withWorkshopDb(
      (workshopDatabase) => workshopDatabase.transaction(operation),
      environment,
    ),
    blobPlatform: createWorkshopBlobPlatform(blob),
    crypto: createPublicationCryptoPort(signing),
  });
}

let stepService: WorkshopPublicationWorkflowStepService | undefined;

/** Secrets and remote clients are composed only after an enabled runtime path is reached. */
export function getWorkshopPublicationWorkflowStepService():
  WorkshopPublicationWorkflowStepService {
  stepService ??= createWorkshopPublicationWorkflowStepRuntime();
  return stepService;
}
