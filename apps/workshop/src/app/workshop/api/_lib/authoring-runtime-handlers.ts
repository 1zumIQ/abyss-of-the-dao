import 'server-only';

import {
  workshopAuthoringDraftDiffRequestService,
  workshopAuthoringReadModelRequestService,
  workshopAuthoringRequestService,
  workshopDraftResolutionPreviewRequestService,
} from '@/modules/authoring/server';
import { hasWorkshopSession } from '@/modules/identity/server';

import { createWorkshopAuthoringHttpHandlers } from './authoring-handlers';
import { createWorkshopAuthoringDiffHttpHandlers } from './authoring-diff-handlers';
import { createWorkshopAuthoringReadHttpHandlers } from './authoring-read-handlers';
import {
  createWorkshopAuthoringResolutionPreviewHttpHandlers,
} from './authoring-resolution-preview-handlers';

export const workshopAuthoringHttpHandlers = createWorkshopAuthoringHttpHandlers({
  getRequestService: () => workshopAuthoringRequestService,
  environment: process.env,
});

export const workshopAuthoringReadHttpHandlers = createWorkshopAuthoringReadHttpHandlers({
  getRequestService: () => workshopAuthoringReadModelRequestService,
  hasSession: hasWorkshopSession,
  environment: process.env,
});

export const workshopAuthoringDiffHttpHandlers = createWorkshopAuthoringDiffHttpHandlers({
  getRequestService: () => workshopAuthoringDraftDiffRequestService,
  environment: process.env,
});

export const workshopAuthoringResolutionPreviewHttpHandlers =
  createWorkshopAuthoringResolutionPreviewHttpHandlers({
    getRequestService: () => workshopDraftResolutionPreviewRequestService,
    environment: process.env,
  });
