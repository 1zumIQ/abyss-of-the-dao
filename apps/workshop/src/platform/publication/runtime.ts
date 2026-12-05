import 'server-only';

import {
  createWorkshopBlobPlatform,
} from '#workshop/provider/blob';
import { verifyNormalizedPublicationImage } from '#workshop/provider/publication-image-verifier';
import { withWorkshopDb } from '@/platform/database';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type {
  WorkshopPublicationWorkflowStepService,
} from '@daoyuan/publication/domain';

import { createDrizzleWorkshopPublicationPersistence } from '@daoyuan/publication/server/drizzle-persistence';
import { registryPublicationHandoff } from '@daoyuan/registry/server/publication/handoff';
import {
  createPublicationCryptoPort,
  createWorkshopPublicationStepService,
} from '@daoyuan/publication/server/service';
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
    persistence: createDrizzleWorkshopPublicationPersistence(registryPublicationHandoff),
    runTransaction: (operation) => withWorkshopDb(
      (workshopDatabase) => workshopDatabase.transaction(operation),
      environment,
    ),
    blobPlatform: createWorkshopBlobPlatform(blob),
    crypto: createPublicationCryptoPort(signing),
    verifyImage: verifyNormalizedPublicationImage,
  });
}

let stepService: WorkshopPublicationWorkflowStepService | undefined;

/** Secrets and remote clients are composed only after an enabled runtime path is reached. */
export function getWorkshopPublicationWorkflowStepService():
  WorkshopPublicationWorkflowStepService {
  stepService ??= createWorkshopPublicationWorkflowStepRuntime();
  return stepService;
}
