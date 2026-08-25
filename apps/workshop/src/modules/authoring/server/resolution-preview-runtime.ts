import 'server-only';

import type {
  WorkshopReadOnlyRequestIdentity,
} from '@/modules/identity/server/request-actor';
import {
  createDrizzleWorkshopTrustedPackageCatalogReadPort,
} from '@/modules/resolution/server/drizzle-trusted-package-catalog';
import {
  createPublishedWorkshopTrustedCatalogLoader,
} from '@/modules/resolution/server/published-catalog';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

import {
  createWorkshopDraftResolutionPreviewRequestService,
  createWorkshopDraftResolutionPreviewService,
} from './draft-resolution-preview';
import {
  createDrizzleWorkshopAuthoringCurrentDraftSourcePersistence,
} from './drizzle-current-draft-source';

function createWorkshopAuthoringResolutionPreviewRuntime(
  requestIdentity: WorkshopReadOnlyRequestIdentity<WorkshopDatabaseTransaction>,
): ReturnType<typeof createWorkshopDraftResolutionPreviewRequestService> {
  const service = createWorkshopDraftResolutionPreviewService(
    createDrizzleWorkshopAuthoringCurrentDraftSourcePersistence(),
    createPublishedWorkshopTrustedCatalogLoader(
      createDrizzleWorkshopTrustedPackageCatalogReadPort(),
    ),
  );
  return createWorkshopDraftResolutionPreviewRequestService(
    requestIdentity,
    service,
  );
}

let runtime:
  ReturnType<typeof createWorkshopDraftResolutionPreviewRequestService> | undefined;

export function getWorkshopAuthoringResolutionPreviewRequestService(
  requestIdentity: WorkshopReadOnlyRequestIdentity<WorkshopDatabaseTransaction>,
): ReturnType<typeof createWorkshopDraftResolutionPreviewRequestService> {
  runtime ??= createWorkshopAuthoringResolutionPreviewRuntime(requestIdentity);
  return runtime;
}
