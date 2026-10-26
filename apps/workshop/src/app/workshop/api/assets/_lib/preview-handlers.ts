import 'server-only';

import {
  createDrizzleWorkshopImagePreviewPersistence,
} from '@daoyuan/editor/authoring/server/drizzle-image-preview-persistence';
import { createWorkshopImagePreviewOperations } from '@daoyuan/assets/server/preview-operations';
import {
  workshopReadOnlyRequestIdentity,
} from '@/app/workshop/_lib/read-only-request-identity';
import {
  createWorkshopBlobReadPlatform,
} from '#workshop/provider/blob-read';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import {
  createWorkshopAssetPreviewHttpHandlers,
} from './handlers';

export const workshopAssetPreviewHttpHandlers = createWorkshopAssetPreviewHttpHandlers({
  createOperations: () => createWorkshopImagePreviewOperations({
    persistence: createDrizzleWorkshopImagePreviewPersistence(),
    requestIdentity: workshopReadOnlyRequestIdentity,
    blobPlatform: createWorkshopBlobReadPlatform(),
  }),
  environment: process.env,
  reportFailure: reportWorkshopFailure,
});
