import 'server-only';

import {
  getWorkshopPublicationCleanupService,
} from '@/modules/publication/server/cleanup-runtime';

import {
  createWorkshopPublicationCleanupMaintenanceHttpHandlers,
} from './handlers';
import {
  createWorkshopPublicationCleanupPreviewRelay,
} from './preview-relay';

export const workshopPublicationCleanupMaintenanceHttpHandlers = (
  createWorkshopPublicationCleanupMaintenanceHttpHandlers({
    environment: process.env,
    getMaintenanceService: getWorkshopPublicationCleanupService,
    relayPreviewMaintenance: createWorkshopPublicationCleanupPreviewRelay({
      environment: process.env,
    }),
  })
);
