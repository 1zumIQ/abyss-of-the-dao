import 'server-only';

import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';
import { deferWorkshopCleanupOutbox } from '@/modules/cleanup/server/publisher';
import {
  createDrizzleWorkshopImageUploadPersistence,
} from '@/modules/assets/server/drizzle-upload-persistence';
import {
  createWorkshopImageUploadOperations,
  type WorkshopImageUploadOperations,
} from '@/modules/assets/server/upload-operations';
import {
  createWorkshopAssetUploadHttpHandlers,
} from '@/app/workshop/api/assets/_lib/handlers';
import { reportWorkshopFailure } from '@/platform/observability/server/reporter';
import { resolveWorkshopDeploymentEnvironment } from '#workshop/provider/runtime-environment';

let operations: WorkshopImageUploadOperations | undefined;

/** Resolves request secrets only after the enabled handler accepts the request. */
function loadWorkshopImageUploadOperations(): WorkshopImageUploadOperations {
  if (operations) return operations;
  const environment = resolveWorkshopDeploymentEnvironment(process.env);
  operations = createWorkshopImageUploadOperations({
    persistence: createDrizzleWorkshopImageUploadPersistence(),
    requestIdentity: createWorkshopRegistryBackedRequestIdentity(),
    environment,
    deferCleanupOutbox: outboxId => deferWorkshopCleanupOutbox(outboxId, process.env),
  });
  return operations;
}

export const workshopAssetUploadHttpHandlers = createWorkshopAssetUploadHttpHandlers({
  getOperations: loadWorkshopImageUploadOperations,
  environment: process.env,
  reportFailure: reportWorkshopFailure,
});
