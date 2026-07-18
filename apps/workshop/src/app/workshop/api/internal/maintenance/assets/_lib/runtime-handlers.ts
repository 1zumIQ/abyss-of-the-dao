import 'server-only';

import { getWorkshopImageAssetMaintenanceService } from '@/modules/assets/server';

import { createWorkshopAssetMaintenanceHttpHandlers } from './handlers';
import { createWorkshopPreviewMaintenanceRelay } from './preview-relay';

export const workshopAssetMaintenanceHttpHandlers = createWorkshopAssetMaintenanceHttpHandlers({
  environment: process.env,
  getMaintenanceService: getWorkshopImageAssetMaintenanceService,
  relayPreviewMaintenance: createWorkshopPreviewMaintenanceRelay({
    environment: process.env,
  }),
});
