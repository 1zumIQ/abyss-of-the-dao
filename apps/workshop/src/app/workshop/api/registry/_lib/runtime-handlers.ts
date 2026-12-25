import 'server-only';

import {
  createMaterializedRegistryPublicReader,
} from '@daoyuan/registry/server/materialized/public-reader';
import {
  getWorkshopMaterializedRegistryRuntime,
} from '@/platform/registry/materialized-runtime';

import {
  createWorkshopRegistryHttpHandlers,
  type WorkshopRegistryRouteService,
} from './handlers';

let requestService: WorkshopRegistryRouteService | undefined;

function getRequestService(): WorkshopRegistryRouteService {
  if (requestService === undefined) {
    const runtime = getWorkshopMaterializedRegistryRuntime();
    requestService = createMaterializedRegistryPublicReader({
      loadSnapshot: runtime.loadSnapshot,
      fetchReleaseDocumentBytes: runtime.fetchReleaseDocumentBytes,
      releaseDocuments: runtime.releaseDocuments,
    });
  }
  return requestService;
}

export const workshopRegistryHttpHandlers = createWorkshopRegistryHttpHandlers({
  environment: process.env,
  getRequestService,
});
