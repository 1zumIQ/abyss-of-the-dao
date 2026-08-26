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
  resolveWorkshopImageUploadCallbackUrl,
} from '@/modules/assets/server/upload-configuration';
import {
  createWorkshopBlobPlatform,
} from '#workshop/provider/blob';
import {
  resolveWorkshopBlobProviderConfig,
} from '#workshop/provider/blob-config';
import { withWorkshopDb } from '@/platform/database/server/client';
import {
  createWorkshopAssetUploadHttpHandlers,
} from '@/app/workshop/api/assets/_lib/handlers';
import { reportWorkshopFailure } from '@/platform/observability/server/reporter';

let operations: WorkshopImageUploadOperations | undefined;

/** Resolves request secrets only after the enabled handler accepts the request. */
function loadWorkshopImageUploadOperations(): WorkshopImageUploadOperations {
  if (operations) return operations;
  const config = resolveWorkshopBlobProviderConfig(process.env);
  const blobPlatform = createWorkshopBlobPlatform(config);
  operations = createWorkshopImageUploadOperations({
    persistence: createDrizzleWorkshopImageUploadPersistence(),
    requestIdentity: createWorkshopRegistryBackedRequestIdentity(),
    privateStore: blobPlatform.privateStore,
    environment: blobPlatform.environment,
    uploadCallbackUrl: resolveWorkshopImageUploadCallbackUrl(process.env),
    runTransaction: operation => withWorkshopDb(
      database => database.transaction(operation),
      process.env,
    ),
    deferCleanupOutbox: outboxId => deferWorkshopCleanupOutbox(outboxId, process.env),
  });
  return operations;
}

export const workshopAssetUploadHttpHandlers = createWorkshopAssetUploadHttpHandlers({
  getOperations: loadWorkshopImageUploadOperations,
  environment: process.env,
  reportFailure: reportWorkshopFailure,
});
