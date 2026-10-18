import 'server-only';

import {
  getWorkshopImageAssetMaintenanceService,
} from '@/app/workshop/api/_lib/image-asset-runtime';

import { createWorkshopAssetMaintenanceHttpHandlers } from './handlers';
import { createWorkshopPreviewMaintenanceRelay } from './preview-relay';

export const workshopAssetMaintenanceHttpHandlers = createWorkshopAssetMaintenanceHttpHandlers({
  environment: process.env,
  getMaintenanceService: getWorkshopImageAssetMaintenanceService,
  relayPreviewMaintenance: createWorkshopPreviewMaintenanceRelay({
    environment: process.env,
  }),
});
