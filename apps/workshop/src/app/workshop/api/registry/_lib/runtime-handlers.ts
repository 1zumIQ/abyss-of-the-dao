import 'server-only';

import { getWorkshopRegistryService } from '@/modules/registry/server';

import {
  createWorkshopRegistryHttpHandlers,
  type WorkshopRegistryRouteService,
} from './handlers';
import { createWorkshopRegistryRequestService } from './request-service';

let requestService: WorkshopRegistryRouteService | undefined;

function getWorkshopRegistryRequestService(): WorkshopRegistryRouteService {
  requestService ??= createWorkshopRegistryRequestService(
    getWorkshopRegistryService(),
  );
  return requestService;
}

export const workshopRegistryHttpHandlers = createWorkshopRegistryHttpHandlers({
  environment: process.env,
  getRequestService: getWorkshopRegistryRequestService,
});
