import 'server-only';

import {
  getWorkshopAuthoringRuntime,
} from '@/modules/authoring/server/runtime';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import { createWorkshopDraftAssetHttpHandlers } from './asset-handlers';

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

export const workshopDraftAssetHttpHandlers = createWorkshopDraftAssetHttpHandlers({
  getRequestService: () => getWorkshopAuthoringRuntime(requestIdentity).requestService,
  environment: process.env,
});
