import 'server-only';

import {
  getWorkshopRegistryMaintenanceService,
} from '@/modules/publication/server/registry-publication-runtime';
import {
  createWorkshopPreviewRegistryMaintenanceRelay,
} from '#workshop/provider/maintenance-relays';

import { createWorkshopMaintenanceFailureReporter } from '../../_lib/failure-reporting';
import { createWorkshopRegistryMaintenanceHttpHandlers } from './handlers';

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
