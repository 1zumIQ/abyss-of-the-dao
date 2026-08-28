import 'server-only';

import {
  getWorkshopAuthoringResolutionPreviewRequestService,
} from '@/modules/authoring/server/resolution-preview-runtime';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import {
  createWorkshopAuthoringResolutionPreviewHttpHandlers,
} from './authoring-resolution-preview-handlers';

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

export const workshopAuthoringResolutionPreviewHttpHandlers =
  createWorkshopAuthoringResolutionPreviewHttpHandlers({
    getRequestService: () => getWorkshopAuthoringResolutionPreviewRequestService(
      requestIdentity,
    ),
    environment: process.env,
  });
