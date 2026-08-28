import 'server-only';

import {
  getWorkshopAuthoringDraftDiffRequestService,
} from '@/modules/authoring/server/draft-diff-runtime';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import { createWorkshopAuthoringDiffHttpHandlers } from './authoring-diff-handlers';

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

export const workshopAuthoringDiffHttpHandlers = createWorkshopAuthoringDiffHttpHandlers({
  getRequestService: () => getWorkshopAuthoringDraftDiffRequestService(
    requestIdentity,
  ),
  environment: process.env,
});
