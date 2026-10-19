import 'server-only';

import {
  workshopWorkflowDispatchProvider,
} from '#workshop/provider/workflow-dispatch-provider';

import {
  createRuntimeWorkshopWorkflowDispatchService,
  type WorkshopWorkflowDispatchService,
} from './service';

let service: WorkshopWorkflowDispatchService | undefined;

export function getWorkshopWorkflowDispatchService():
WorkshopWorkflowDispatchService {
  service ??= createRuntimeWorkshopWorkflowDispatchService(
    workshopWorkflowDispatchProvider,
  );
  return service;
}
