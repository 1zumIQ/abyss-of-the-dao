import 'server-only';

import {
  getWorkshopRegistryMaintenanceService,
} from '@/modules/publication/server/registry-publication-runtime';

import { createWorkshopMaintenanceFailureReporter } from '../../_lib/failure-reporting';
import { createWorkshopRegistryMaintenanceHttpHandlers } from './handlers';
import { createWorkshopPreviewRegistryMaintenanceRelay } from './preview-relay';

export const workshopRegistryMaintenanceHttpHandlers = (
  createWorkshopRegistryMaintenanceHttpHandlers({
    environment: process.env,
    getMaintenanceService: getWorkshopRegistryMaintenanceService,
    relayPreviewMaintenance: createWorkshopPreviewRegistryMaintenanceRelay({
      environment: process.env,
    }),
    reportFailure: createWorkshopMaintenanceFailureReporter('registry'),
  })
);
