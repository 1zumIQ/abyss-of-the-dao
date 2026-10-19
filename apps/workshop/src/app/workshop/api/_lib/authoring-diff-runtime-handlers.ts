import 'server-only';

import {
  createWorkshopAuthoringDraftDiffRuntime,
} from '@/modules/authoring/server/draft-diff-runtime';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import { createWorkshopAuthoringDiffHttpHandlers } from './authoring-diff-handlers';

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();
/** Adapters are composed lazily, after the Workshop zone gate passes. */
let requestService: ReturnType<typeof createWorkshopAuthoringDraftDiffRuntime> | undefined;

export const workshopAuthoringDiffHttpHandlers = createWorkshopAuthoringDiffHttpHandlers({
  getRequestService: () => (
    requestService ??= createWorkshopAuthoringDraftDiffRuntime(requestIdentity)
  ),
  environment: process.env,
});
