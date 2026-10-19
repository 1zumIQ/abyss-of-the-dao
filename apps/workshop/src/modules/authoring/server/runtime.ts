import 'server-only';

import type {
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import {
  loadPublishedWorkshopRegistryCardCatalog,
} from '@/modules/registry/server/card-catalog';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

import {
  createDrizzleWorkshopAuthoringCurrentDraftSourcePersistence,
} from './drizzle-current-draft-source';
import {
  createDrizzleAuthoringPersistence,
} from './drizzle-persistence';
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

/** Composes adapters; the caller owning the identity owns any lazy cache. */
export function createWorkshopAuthoringRequestRuntime(
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
): ReturnType<typeof createWorkshopAuthoringRequestService> {
  const currentDraftSource = createDrizzleWorkshopAuthoringCurrentDraftSourcePersistence();
  const service = createWorkshopAuthoringService(
    createDrizzleAuthoringPersistence(),
    undefined,
    undefined,
    createWorkshopAuthoringRegistryRelationCatalog(
      createDrizzleWorkshopAuthoringRegistryRelationLookup(),
      loadPublishedWorkshopRegistryCardCatalog,
    ),
  );
  return createWorkshopAuthoringRequestService(
    requestIdentity,
    service,
    currentDraftSource,
  );
}
