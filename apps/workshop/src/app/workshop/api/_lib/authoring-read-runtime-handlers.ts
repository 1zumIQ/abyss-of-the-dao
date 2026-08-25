import 'server-only';

import {
  getWorkshopAuthoringReadRequestService,
} from '@/modules/authoring/server/read-runtime';
import {
  hasWorkshopSession,
} from '@/modules/identity/server/request-actor';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import { createWorkshopAuthoringReadHttpHandlers } from './authoring-read-handlers';

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

export const workshopAuthoringReadHttpHandlers = createWorkshopAuthoringReadHttpHandlers({
  getRequestService: () => getWorkshopAuthoringReadRequestService(requestIdentity),
  hasSession: hasWorkshopSession,
  environment: process.env,
});
