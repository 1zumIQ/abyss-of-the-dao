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
} from '@/modules/assets/server/normalization-operations';
import { normalizeWorkshopImage } from '#workshop/provider/image-normalizer';
import {
  createWorkshopBlobPlatform,
} from '#workshop/provider/blob';
import { withWorkshopDb } from '@/platform/database/server/client';
import { reportWorkshopFailure } from '@/platform/observability/server/reporter';

import {
  createWorkshopAssetNormalizationHttpHandler,
} from './handlers';

export const workshopAssetNormalizeUploadHandler =
  createWorkshopAssetNormalizationHttpHandler({
    createOperations: () => createWorkshopImageNormalizationOperations({
      persistence: createDrizzleWorkshopImageNormalizationPersistence(),
      requestIdentity: createWorkshopRegistryBackedRequestIdentity(),
      blobPlatform: createWorkshopBlobPlatform(),
      normalizeImage: normalizeWorkshopImage,
      runTransaction: operation => withWorkshopDb(
        database => database.transaction(operation),
        process.env,
      ),
      deferCleanupOutbox: outboxId => deferWorkshopCleanupOutbox(outboxId, process.env),
    }),
    environment: process.env,
    reportFailure: reportWorkshopFailure,
  });
