import 'server-only';

import {
  createWorkshopAuthoringRequestRuntime,
} from '@/modules/authoring/server/runtime';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import { createWorkshopAuthoringHttpHandlers } from './authoring-handlers';

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();
/** Adapters are composed lazily, after the Workshop zone gate passes. */
let requestService: ReturnType<typeof createWorkshopAuthoringRequestRuntime> | undefined;

export const workshopAuthoringHttpHandlers = createWorkshopAuthoringHttpHandlers({
  getRequestService: () => (
    requestService ??= createWorkshopAuthoringRequestRuntime(requestIdentity)
  ),
  environment: process.env,
});
