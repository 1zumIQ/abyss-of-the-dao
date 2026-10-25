import 'server-only';

import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';
import { deferWorkshopCleanupOutbox } from '@/modules/cleanup/server/publisher';
import {
  createDrizzleWorkshopImageUploadPersistence,
} from '@/modules/assets/server/drizzle-upload-persistence';
import { createWorkshopImageUploadOperations } from '@/modules/assets/server/upload-operations';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import { resolveWorkshopDeploymentEnvironment } from '#workshop/provider/runtime-environment';

import {
  createWorkshopAssetUploadHttpHandlers,
} from './handlers';

export const workshopAssetUploadHttpHandlers = createWorkshopAssetUploadHttpHandlers({
  createOperations: () => createWorkshopImageUploadOperations({
    persistence: createDrizzleWorkshopImageUploadPersistence(),
    requestIdentity: createWorkshopRegistryBackedRequestIdentity(),
    environment: resolveWorkshopDeploymentEnvironment(process.env),
    deferCleanupOutbox: outboxId => deferWorkshopCleanupOutbox(outboxId, process.env),
  }),
  environment: process.env,
  reportFailure: reportWorkshopFailure,
});
