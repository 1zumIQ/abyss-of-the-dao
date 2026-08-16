import 'server-only';

import {
  createWorkshopPublicationCleanupMaintenanceHttpHandlers,
} from './handlers';

export const workshopPublicationCleanupMaintenanceHttpHandlers = (
  createWorkshopPublicationCleanupMaintenanceHttpHandlers({
    environment: process.env,
  })
);
