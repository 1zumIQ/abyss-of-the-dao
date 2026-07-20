import 'server-only';

import { workshopAuthoringRequestService } from '@/modules/authoring/server';

import { createWorkshopDraftAssetHttpHandlers } from './asset-handlers';

export const workshopDraftAssetHttpHandlers = createWorkshopDraftAssetHttpHandlers({
  getRequestService: () => workshopAuthoringRequestService,
  environment: process.env,
});
