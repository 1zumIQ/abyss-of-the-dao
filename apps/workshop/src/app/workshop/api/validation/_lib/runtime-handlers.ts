import 'server-only';

import { getWorkshopValidationRequestService } from '@/modules/validation/server';

import { createWorkshopValidationHttpHandlers } from './handlers';

export const workshopValidationHttpHandlers = createWorkshopValidationHttpHandlers({
  getRequestService: getWorkshopValidationRequestService,
  environment: process.env,
});
