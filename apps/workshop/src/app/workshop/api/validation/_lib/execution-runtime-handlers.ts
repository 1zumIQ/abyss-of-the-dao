import 'server-only';

import {
  createWorkshopValidationRuntime,
} from '@/modules/validation/server/runtime';
import {
  workshopValidationExecutionDispatcher,
} from '#workshop/provider/validation-workflow';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';
import type {
  WorkshopValidationRequestService,
} from '@/modules/validation/server/request-service';

import { createWorkshopValidationHttpHandlers } from './handlers';

let requestService: WorkshopValidationRequestService | undefined;

function getWorkshopValidationRequestService(): WorkshopValidationRequestService {
  requestService ??= createWorkshopValidationRuntime(
    createWorkshopRegistryBackedRequestIdentity(),
    process.env,
    workshopValidationExecutionDispatcher,
  );
  return requestService;
}

export const workshopValidationExecutionHttpHandlers =
  createWorkshopValidationHttpHandlers({
    getRequestService: getWorkshopValidationRequestService,
    environment: process.env,
  });
