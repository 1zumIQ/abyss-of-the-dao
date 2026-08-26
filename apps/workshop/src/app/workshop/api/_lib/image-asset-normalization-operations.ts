import 'server-only';

import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';
import { deferWorkshopCleanupOutbox } from '@/modules/cleanup/server/publisher';
import {
  createDrizzleWorkshopImageNormalizationPersistence,
} from '@/modules/assets/server/drizzle-normalization-persistence';
import {
  createWorkshopImageNormalizationOperations,
  type WorkshopImageNormalizationOperations,
} from '@/modules/assets/server/normalization-operations';
import { normalizeWorkshopImage } from '#workshop/provider/image-normalizer';
import {
  createWorkshopBlobPlatform,
} from '#workshop/provider/blob';
import { deferWorkshopTask } from '#workshop/provider/request-lifecycle';
import { withWorkshopDb } from '@/platform/database/server/client';
import {
  createWorkshopAssetNormalizationHttpHandler,
} from '@/app/workshop/api/assets/_lib/handlers';
import { reportWorkshopFailure } from '@/platform/observability/server/reporter';

let operations: WorkshopImageNormalizationOperations | undefined;

function loadWorkshopImageNormalizationOperations(): WorkshopImageNormalizationOperations {
  if (operations) return operations;
  const blobPlatform = createWorkshopBlobPlatform();
  operations = createWorkshopImageNormalizationOperations({
    persistence: createDrizzleWorkshopImageNormalizationPersistence(),
    requestIdentity: createWorkshopRegistryBackedRequestIdentity(),
    blobPlatform,
    normalizeImage: normalizeWorkshopImage,
    deferTask: deferWorkshopTask,
    runTransaction: operation => withWorkshopDb(
      database => database.transaction(operation),
      process.env,
    ),
    deferCleanupOutbox: outboxId => deferWorkshopCleanupOutbox(outboxId, process.env),
  });
  return operations;
}

export const workshopAssetNormalizeUploadHandler =
  createWorkshopAssetNormalizationHttpHandler({
    getOperations: loadWorkshopImageNormalizationOperations,
    environment: process.env,
    reportFailure: reportWorkshopFailure,
  });
