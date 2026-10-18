import 'server-only';

import {
  getWorkshopValidationReadRequestService,
} from '@/modules/validation/server/read-runtime';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import { createWorkshopValidationHttpHandlers } from './handlers';

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

export const workshopValidationHttpHandlers = createWorkshopValidationHttpHandlers({
  getRequestService: () => getWorkshopValidationReadRequestService(
    requestIdentity,
  ),
  environment: process.env,
});
