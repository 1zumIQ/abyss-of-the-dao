import 'server-only';

import {
  createDrizzleWorkshopImagePreviewPersistence,
} from '@/modules/authoring/server/drizzle-image-preview-persistence';
import {
  createWorkshopImagePreviewOperations,
  type WorkshopImagePreviewOperations,
} from '@/modules/assets/server/preview-operations';
import {
  workshopReadOnlyRequestIdentity,
} from '@/modules/identity/server/read-only-request-identity';
import {
  createWorkshopBlobReadPlatform,
} from '#workshop/provider/blob-read';
import {
  createWorkshopAssetPreviewHttpHandlers,
} from '@/app/workshop/api/assets/_lib/handlers';
import { reportWorkshopFailure } from '@/platform/observability/server/reporter';

let operations: WorkshopImagePreviewOperations | undefined;

function loadWorkshopImagePreviewOperations(): WorkshopImagePreviewOperations {
  operations ??= createWorkshopImagePreviewOperations({
    persistence: createDrizzleWorkshopImagePreviewPersistence(),
    requestIdentity: workshopReadOnlyRequestIdentity,
    blobPlatform: createWorkshopBlobReadPlatform(),
  });
  return operations;
}

export const workshopAssetPreviewHttpHandlers = createWorkshopAssetPreviewHttpHandlers({
  getOperations: loadWorkshopImagePreviewOperations,
  environment: process.env,
  reportFailure: reportWorkshopFailure,
});
