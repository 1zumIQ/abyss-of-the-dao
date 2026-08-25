import 'server-only';

import {
  createDrizzleWorkshopContentDiffBaselinePort,
} from '@/modules/content-diff/server';
import type {
  WorkshopReadOnlyRequestIdentity,
} from '@/modules/identity/server/request-actor';
import {
  createDrizzleWorkshopTrustedPackageCatalogReadPort,
} from '@/modules/resolution/server/drizzle-trusted-package-catalog';
import {
  createPublishedWorkshopTrustedCatalogLoader,
} from '@/modules/resolution/server/published-catalog';
import { loadPublishedWorkshopRegistryCardCatalog } from '@/modules/registry/server';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

import {
  createWorkshopAuthoringDraftDiffRequestService,
  createWorkshopAuthoringDraftDiffService,
} from './draft-diff';
import {
  createWorkshopDraftResolutionPreviewRequestService,
  createWorkshopDraftResolutionPreviewService,
} from './draft-resolution-preview';
import {
  createDrizzleWorkshopAuthoringCurrentDraftSourcePersistence,
} from './drizzle-current-draft-source';
import {
  createDrizzleWorkshopAuthoringDraftDiffPersistence,
} from './drizzle-draft-diff';
import {
  createDrizzleAuthoringPersistence,
} from './drizzle-persistence';
import {
  createDrizzleWorkshopAuthoringReadModel,
} from './drizzle-read-model';
import {
  createWorkshopAuthoringReadModelRequestService,
} from './read-model-request-service';
import {
  createWorkshopAuthoringRegistryRelationCatalog,
} from './registry-relation-catalog';
import {
  createDrizzleWorkshopAuthoringRegistryRelationLookup,
} from './drizzle-registry-relation-catalog';
import {
  createWorkshopAuthoringRequestService,
} from './request-service';
import {
  createWorkshopAuthoringService,
} from './service';

export type WorkshopAuthoringRuntime = Readonly<{
  requestService: ReturnType<typeof createWorkshopAuthoringRequestService>;
  readModel: ReturnType<typeof createDrizzleWorkshopAuthoringReadModel>;
  readModelRequestService:
    ReturnType<typeof createWorkshopAuthoringReadModelRequestService>;
  draftDiffRequestService:
    ReturnType<typeof createWorkshopAuthoringDraftDiffRequestService>;
  draftResolutionPreviewRequestService:
    ReturnType<typeof createWorkshopDraftResolutionPreviewRequestService>;
}>;

export function createWorkshopAuthoringRuntime(
  requestIdentity: WorkshopReadOnlyRequestIdentity<WorkshopDatabaseTransaction>,
): WorkshopAuthoringRuntime {
  const service = createWorkshopAuthoringService(
    createDrizzleAuthoringPersistence(),
    undefined,
    undefined,
    undefined,
    createWorkshopAuthoringRegistryRelationCatalog(
      createDrizzleWorkshopAuthoringRegistryRelationLookup(),
      loadPublishedWorkshopRegistryCardCatalog,
    ),
  );
  const readModel = createDrizzleWorkshopAuthoringReadModel();
  const currentDraftSource = createDrizzleWorkshopAuthoringCurrentDraftSourcePersistence();
  const draftDiff = createWorkshopAuthoringDraftDiffService({
    persistence: createDrizzleWorkshopAuthoringDraftDiffPersistence(),
    baseline: createDrizzleWorkshopContentDiffBaselinePort(),
  });
  const draftResolutionPreview = createWorkshopDraftResolutionPreviewService(
    currentDraftSource,
    createPublishedWorkshopTrustedCatalogLoader(
      createDrizzleWorkshopTrustedPackageCatalogReadPort(),
    ),
  );
  return Object.freeze({
    requestService: createWorkshopAuthoringRequestService(
      requestIdentity,
      service,
      currentDraftSource,
    ),
    readModel,
    readModelRequestService: createWorkshopAuthoringReadModelRequestService(
      requestIdentity,
      readModel,
    ),
    draftDiffRequestService: createWorkshopAuthoringDraftDiffRequestService(
      requestIdentity,
      draftDiff,
    ),
    draftResolutionPreviewRequestService:
      createWorkshopDraftResolutionPreviewRequestService(
        requestIdentity,
        draftResolutionPreview,
      ),
  });
}

let runtime: WorkshopAuthoringRuntime | undefined;

export function getWorkshopAuthoringRuntime(
  requestIdentity: WorkshopReadOnlyRequestIdentity<WorkshopDatabaseTransaction>,
): WorkshopAuthoringRuntime {
  runtime ??= createWorkshopAuthoringRuntime(requestIdentity);
  return runtime;
}
