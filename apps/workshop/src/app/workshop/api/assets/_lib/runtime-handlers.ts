import 'server-only';

import {
  getWorkshopImageAssetRequestService,
} from '@/app/workshop/api/_lib/image-asset-runtime';

import { createWorkshopAssetHttpHandlers } from './handlers';

export const workshopAssetHttpHandlers = createWorkshopAssetHttpHandlers({
  getRequestService: getWorkshopImageAssetRequestService,
  environment: process.env,
});
