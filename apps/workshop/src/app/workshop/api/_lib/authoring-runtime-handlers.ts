import 'server-only';

import {
  getWorkshopAuthoringRuntime,
} from '@/modules/authoring/server/runtime';
import {
  hasWorkshopSession,
} from '@/modules/identity/server/request-actor';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import { createWorkshopAuthoringHttpHandlers } from './authoring-handlers';
import { createWorkshopAuthoringDiffHttpHandlers } from './authoring-diff-handlers';
import { createWorkshopAuthoringReadHttpHandlers } from './authoring-read-handlers';
import {
  createWorkshopAuthoringResolutionPreviewHttpHandlers,
} from './authoring-resolution-preview-handlers';

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

export const workshopAuthoringHttpHandlers = createWorkshopAuthoringHttpHandlers({
  getRequestService: () => getWorkshopAuthoringRuntime(requestIdentity).requestService,
  environment: process.env,
});

export const workshopAuthoringReadHttpHandlers = createWorkshopAuthoringReadHttpHandlers({
  getRequestService: () => getWorkshopAuthoringRuntime(
    requestIdentity,
  ).readModelRequestService,
  hasSession: hasWorkshopSession,
  environment: process.env,
});

export const workshopAuthoringDiffHttpHandlers = createWorkshopAuthoringDiffHttpHandlers({
  getRequestService: () => getWorkshopAuthoringRuntime(
    requestIdentity,
  ).draftDiffRequestService,
  environment: process.env,
});

export const workshopAuthoringResolutionPreviewHttpHandlers =
  createWorkshopAuthoringResolutionPreviewHttpHandlers({
    getRequestService: () => getWorkshopAuthoringRuntime(
      requestIdentity,
    ).draftResolutionPreviewRequestService,
    environment: process.env,
  });
