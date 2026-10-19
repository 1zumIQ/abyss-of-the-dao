import 'server-only';

import {
  createWorkshopAuthoringResolutionPreviewRuntime,
} from '@/modules/authoring/server/resolution-preview-runtime';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import {
  createWorkshopAuthoringResolutionPreviewHttpHandlers,
} from './authoring-resolution-preview-handlers';

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();
/** Adapters are composed lazily, after the Workshop zone gate passes. */
let requestService:
  ReturnType<typeof createWorkshopAuthoringResolutionPreviewRuntime> | undefined;

export const workshopAuthoringResolutionPreviewHttpHandlers =
  createWorkshopAuthoringResolutionPreviewHttpHandlers({
    getRequestService: () => (
      requestService ??= createWorkshopAuthoringResolutionPreviewRuntime(
        requestIdentity,
      )
    ),
    environment: process.env,
  });
