import 'server-only';

import {
  getWorkshopPublicationCleanupService,
} from '@/modules/publication/server/cleanup-runtime';
import {
  createWorkshopPublicationCleanupPreviewRelay,
} from '#workshop/provider/maintenance-relays';

import {
  createWorkshopPublicationCleanupMaintenanceHttpHandlers,
} from './handlers';

export const workshopPublicationCleanupMaintenanceHttpHandlers = (
  createWorkshopPublicationCleanupMaintenanceHttpHandlers({
    environment: process.env,
    getMaintenanceService: getWorkshopPublicationCleanupService,
    relayPreviewMaintenance: createWorkshopPublicationCleanupPreviewRelay({
      environment: process.env,
    }),
  })
);
