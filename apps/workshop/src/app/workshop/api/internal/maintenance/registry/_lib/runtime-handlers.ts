import 'server-only';

import {
  getWorkshopRegistryMaintenanceService,
} from '@/modules/publication/server/registry-publication-runtime';
import {
  revalidateWorkshopConsumerPages,
} from '@/modules/registry/server/consumer-page-cache';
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
    refreshConsumerPages: revalidateWorkshopConsumerPages,
    reportFailure: createWorkshopMaintenanceFailureReporter('registry'),
  })
);
