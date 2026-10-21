import 'server-only';

import {
  createMaterializedRegistryPublicReader,
} from '@/modules/registry/server/materialized/public-reader';
import {
  getWorkshopMaterializedRegistryRuntime,
} from '@/modules/registry/server/materialized/runtime';

import {
  createWorkshopRegistryHttpHandlers,
  type WorkshopRegistryRouteService,
} from './handlers';

let requestService: WorkshopRegistryRouteService | undefined;

function getWorkshopMaterializedRegistryRequestService(): WorkshopRegistryRouteService {
  if (requestService === undefined) {
    const runtime = getWorkshopMaterializedRegistryRuntime();
    requestService = createMaterializedRegistryPublicReader({
      loadSnapshot: runtime.loadSnapshot,
      fetchReleaseDocumentBytes: runtime.fetchReleaseDocumentBytes,
    });
  }
  return requestService;
}

export const workshopRegistryHttpHandlers = createWorkshopRegistryHttpHandlers({
  environment: process.env,
  getRequestService: getWorkshopMaterializedRegistryRequestService,
});
