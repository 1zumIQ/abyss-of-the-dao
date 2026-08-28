import 'server-only';

import type {
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

import {
  createWorkshopValidationRequestService,
  type WorkshopValidationExecutionDispatcher,
  type WorkshopValidationRequestService,
} from './request-service';
import {
  createWorkshopValidationExecutionService,
} from './execution-runtime';

export function createWorkshopValidationRuntime(
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
  environment: Readonly<Record<string, string | undefined>>,
  dispatcher: WorkshopValidationExecutionDispatcher,
): WorkshopValidationRequestService {
  return createWorkshopValidationRequestService(
    requestIdentity,
    createWorkshopValidationExecutionService(environment),
    dispatcher,
  );
}
