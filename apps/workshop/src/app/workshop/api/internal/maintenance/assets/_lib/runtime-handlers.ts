import 'server-only';

import { createWorkshopAssetMaintenanceHttpHandlers } from './handlers';

export const workshopAssetMaintenanceHttpHandlers = (
  createWorkshopAssetMaintenanceHttpHandlers({ environment: process.env })
);
