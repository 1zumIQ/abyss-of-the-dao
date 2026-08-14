import 'server-only';

import {
  workshopWorkflowDispatchProvider,
} from '#workshop/provider/workflow-dispatch-provider';

import {
  createRuntimeWorkshopWorkflowDispatchService,
  type WorkshopWorkflowDispatchService,
} from '@/platform/workflow-dispatch';

let service: WorkshopWorkflowDispatchService | undefined;

export function getWorkshopWorkflowDispatchService():
WorkshopWorkflowDispatchService {
  service ??= createRuntimeWorkshopWorkflowDispatchService(
    workshopWorkflowDispatchProvider,
  );
  return service;
}
