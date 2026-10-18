import 'server-only';

import {
  createMaterializedRegistryPublicReader,
} from '@/modules/registry/server/materialized-public-reader';
import {
  getWorkshopMaterializedRegistryRuntime,
} from '@/modules/registry/server/materialized-runtime';

import {
  createWorkshopRegistryHttpHandlers,
  type WorkshopRegistryRouteService,
} from './handlers';
import { createWorkshopRegistryRequestService } from './request-service';

let requestService: WorkshopRegistryRouteService | undefined;

function getWorkshopMaterializedRegistryRequestService(): WorkshopRegistryRouteService {
  if (requestService === undefined) {
    const runtime = getWorkshopMaterializedRegistryRuntime();
    const materialized = createMaterializedRegistryPublicReader({
      loadSnapshot: runtime.loadSnapshot,
      fetchReleaseDocumentBytes: runtime.fetchReleaseDocumentBytes,
    });
    requestService = createWorkshopRegistryRequestService({
      ...materialized,
      // The artifact route has its own materialized redirect handler. Keeping
      // this unreachable port fail-closed prevents a legacy Neon fallback from
      // returning to the generic compatibility composition.
      async getArtifactRedirect() {
        throw new TypeError('Artifact redirects use the dedicated materialized handler');
      },
    });
  }
  return requestService;
}

export const workshopRegistryHttpHandlers = createWorkshopRegistryHttpHandlers({
  environment: process.env,
  getRequestService: getWorkshopMaterializedRegistryRequestService,
});
