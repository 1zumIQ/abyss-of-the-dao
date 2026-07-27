import 'server-only';

import type {
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

import {
  createWorkshopValidationRequestService,
  type WorkshopValidationRequestService,
} from './request-service';
import {
  getWorkshopValidationExecutionService,
} from './execution-runtime';

function executionRuntimeRequired(): never {
  throw new Error('Workshop validation execution requires the Workflow runtime');
}

let runtime: WorkshopValidationRequestService | undefined;

export function getWorkshopValidationReadRequestService(
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
): WorkshopValidationRequestService {
  runtime ??= createWorkshopValidationRequestService(
    requestIdentity,
    getWorkshopValidationExecutionService(),
    Object.freeze({
      enqueueValidationRun: async () => executionRuntimeRequired(),
    }),
  );
  return runtime;
}
