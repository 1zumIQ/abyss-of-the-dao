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
import { withWorkshopDb } from '@/platform/database';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import { withFailurePhase } from '@daoyuan/monitoring/effect';

import {
  createWorkshopAssetNormalizationHttpHandler,
} from './handlers';
import { projectWorkshopAssetError } from './http';

export const workshopAssetNormalizeUploadHandler =
  createWorkshopAssetNormalizationHttpHandler({
    createOperations: () => createWorkshopImageNormalizationOperations({
      persistence: createDrizzleWorkshopImageNormalizationPersistence(drizzleDraftAdmission),
      requestIdentity: createWorkshopRegistryBackedRequestIdentity(),
      blobPlatform: createWorkshopBlobPlatform(),
      normalizeImage: normalizeWorkshopImage,
      runTransaction: operation => withWorkshopDb(
        database => database.transaction(operation),
        process.env,
      ),
      deferCleanupOutbox: outboxId => deferWorkshopCleanupOutbox(outboxId, process.env),
      runStage: (stage, operation) => withFailurePhase(operation, stage),
      // The settlement failure becomes the HTTP failure, whose phase names the
      // settlement stage; this record keeps the original failure it replaced.
      reportSupersededFailure: (primary, _settlement, request) => {
        const projected = projectWorkshopAssetError(primary);
        reportWorkshopFailure(primary, {
          level: 'warning',
          boundary: 'http',
          subsystem: 'assets',
          operation: 'normalize_upload_superseded',
          ...(projected.code === undefined ? {} : { httpCode: projected.code }),
          ...(projected.errorProjection === undefined
            ? {}
            : { errorProjection: projected.errorProjection }),
        }, request);
      },
    }),
    environment: process.env,
    reportFailure: reportWorkshopFailure,
  });
