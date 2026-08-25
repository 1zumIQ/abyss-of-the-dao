import 'server-only';

import {
  getWorkshopAuthoringRequestService,
} from '@/modules/authoring/server/runtime';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import { createWorkshopAuthoringHttpHandlers } from './authoring-handlers';

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

export const workshopAuthoringHttpHandlers = createWorkshopAuthoringHttpHandlers({
  getRequestService: () => getWorkshopAuthoringRequestService(requestIdentity),
  environment: process.env,
});
