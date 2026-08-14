import 'server-only';

import {
  createWorkshopValidationRuntime,
} from '@/modules/validation/server/runtime';
import {
  getWorkshopWorkflowDispatchService,
} from '@/platform/providers/workflow-dispatch-runtime';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';
import type {
  WorkshopValidationRequestService,
} from '@/modules/validation/server/request-service';

import { createWorkshopValidationHttpHandlers } from './handlers';

let requestService: WorkshopValidationRequestService | undefined;

function getWorkshopValidationRequestService(): WorkshopValidationRequestService {
  const dispatch = getWorkshopWorkflowDispatchService();
  requestService ??= createWorkshopValidationRuntime(
    createWorkshopRegistryBackedRequestIdentity(),
    process.env,
    Object.freeze({
      async enqueueValidationRun(validationRunId: string) {
        await dispatch.dispatch({ kind: 'validation', validationRunId });
        return Object.freeze({});
      },
    }),
  );
  return requestService;
}

export const workshopValidationExecutionHttpHandlers =
  createWorkshopValidationHttpHandlers({
    getRequestService: getWorkshopValidationRequestService,
    environment: process.env,
  });
