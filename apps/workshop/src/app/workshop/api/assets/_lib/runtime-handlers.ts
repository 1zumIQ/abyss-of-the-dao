import 'server-only';

import { getWorkshopImageAssetRequestService } from '@/modules/assets/server';

import { createWorkshopAssetHttpHandlers } from './handlers';

export const workshopAssetHttpHandlers = createWorkshopAssetHttpHandlers({
  getRequestService: getWorkshopImageAssetRequestService,
  environment: process.env,
});
