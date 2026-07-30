import 'server-only';

import {
  getWorkshopImageAssetMaintenanceService,
} from '@/app/workshop/api/_lib/image-asset-runtime';
import {
  createWorkshopPreviewMaintenanceRelay,
} from '#workshop/provider/maintenance-relays';

import { createWorkshopAssetMaintenanceHttpHandlers } from './handlers';

export const workshopAssetMaintenanceHttpHandlers = createWorkshopAssetMaintenanceHttpHandlers({
  environment: process.env,
  getMaintenanceService: getWorkshopImageAssetMaintenanceService,
  relayPreviewMaintenance: createWorkshopPreviewMaintenanceRelay({
    environment: process.env,
  }),
});
