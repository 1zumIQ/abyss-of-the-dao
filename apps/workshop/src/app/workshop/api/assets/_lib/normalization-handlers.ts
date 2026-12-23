import 'server-only';

import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';
import { deferWorkshopCleanupOutbox } from '@/platform/cleanup/publisher';
import {
  createDrizzleWorkshopImageNormalizationPersistence,
} from '@daoyuan/assets/server/drizzle-normalization-persistence';
import {
  createWorkshopImageNormalizationOperations,
} from '@daoyuan/assets/server/normalization-operations';
import { drizzleDraftAdmission } from '@daoyuan/editor/authoring/server/drizzle-draft-admission';
import { normalizeWorkshopImage } from '#workshop/provider/image-normalizer';
import {
  createWorkshopBlobPlatform,
} from '#workshop/provider/blob';
import { createWorkshopTransactionRunner } from '@/platform/database';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import { withFailurePhase } from '@daoyuan/monitoring/effect';

import {
  createWorkshopAssetNormalizationHttpHandler,
} from './handlers';

export const workshopAssetNormalizeUploadHandler =
  createWorkshopAssetNormalizationHttpHandler({
    createOperations: () => createWorkshopImageNormalizationOperations({
      persistence: createDrizzleWorkshopImageNormalizationPersistence(drizzleDraftAdmission),
      requestIdentity: createWorkshopRegistryBackedRequestIdentity(),
      blobPlatform: createWorkshopBlobPlatform(),
      normalizeImage: normalizeWorkshopImage,
      runTransaction: createWorkshopTransactionRunner(process.env),
      deferCleanupOutbox: outboxId => deferWorkshopCleanupOutbox(outboxId, process.env),
      runStage: (stage, operation) => withFailurePhase(operation, stage),
    }),
    environment: process.env,
    reportFailure: reportWorkshopFailure,
  });
