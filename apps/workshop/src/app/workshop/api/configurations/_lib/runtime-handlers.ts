import 'server-only';

import { getWorkshopConfigurationRequestService } from '@/modules/configuration/server';

import { createWorkshopConfigurationHttpHandlers } from './handlers';

export const workshopConfigurationHttpHandlers = createWorkshopConfigurationHttpHandlers({
  environment: process.env,
  getRequestService: getWorkshopConfigurationRequestService,
});
