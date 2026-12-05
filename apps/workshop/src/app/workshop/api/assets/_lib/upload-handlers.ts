import 'server-only';

import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';
import { deferWorkshopCleanupOutbox } from '@/platform/cleanup/publisher';
import {
  createDrizzleWorkshopImageUploadPersistence,
} from '@daoyuan/assets/server/drizzle-upload-persistence';
import { createWorkshopImageUploadOperations } from '@daoyuan/assets/server/upload-operations';
import { drizzleDraftAdmission } from '@daoyuan/editor/authoring/server/drizzle-draft-admission';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import { resolveWorkshopDeploymentEnvironment } from '@daoyuan/schema/workshop-runtime-environment';

import {
  createWorkshopAssetUploadHttpHandlers,
} from './handlers';

export const workshopAssetUploadHttpHandlers = createWorkshopAssetUploadHttpHandlers({
  createOperations: () => createWorkshopImageUploadOperations({
    persistence: createDrizzleWorkshopImageUploadPersistence(drizzleDraftAdmission),
    requestIdentity: createWorkshopRegistryBackedRequestIdentity(),
    environment: resolveWorkshopDeploymentEnvironment(process.env),
    deferCleanupOutbox: outboxId => deferWorkshopCleanupOutbox(outboxId, process.env),
  }),
  environment: process.env,
  reportFailure: reportWorkshopFailure,
});
