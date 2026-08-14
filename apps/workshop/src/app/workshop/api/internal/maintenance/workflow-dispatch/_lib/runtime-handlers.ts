import 'server-only';

import {
  createWorkshopPreviewWorkflowDispatchMaintenanceRelay,
} from '#workshop/provider/maintenance-relays';
import {
  getWorkshopWorkflowDispatchService,
} from '@/platform/providers/workflow-dispatch-runtime';

import { createWorkshopMaintenanceFailureReporter } from '../../_lib/failure-reporting';
import { createWorkshopWorkflowDispatchMaintenanceHttpHandlers } from './handlers';

export const workshopWorkflowDispatchMaintenanceHttpHandlers =
  createWorkshopWorkflowDispatchMaintenanceHttpHandlers({
    environment: process.env,
    getService: getWorkshopWorkflowDispatchService,
    relayPreviewMaintenance:
      createWorkshopPreviewWorkflowDispatchMaintenanceRelay({
        environment: process.env,
      }),
    reportFailure: createWorkshopMaintenanceFailureReporter('workflow-dispatch'),
  });
