import 'server-only';

import type {
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';
import {
  getWorkshopWorkflowDispatchService,
} from '@/platform/workflow-dispatch/runtime';

import {
  createWorkshopValidationRequestService,
  type WorkshopValidationRequestService,
} from './request-service';
import {
  createWorkshopValidationExecutionService,
} from './execution-runtime';

export function createWorkshopValidationRuntime(
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
  environment: Readonly<Record<string, string | undefined>>,
): WorkshopValidationRequestService {
  return createWorkshopValidationRequestService(
    requestIdentity,
    createWorkshopValidationExecutionService(environment),
    Object.freeze({
      async enqueueValidationRun(validationRunId: string) {
        await getWorkshopWorkflowDispatchService().dispatch({
          kind: 'validation',
          validationRunId,
        });
      },
    }),
  );
}
