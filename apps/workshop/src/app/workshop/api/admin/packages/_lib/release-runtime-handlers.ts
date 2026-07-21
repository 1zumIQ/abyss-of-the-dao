import 'server-only';

import {
  getWorkshopPackageReleaseModerationRequestService,
  getWorkshopPackageReleaseReadRequestService,
} from '@/modules/moderation/server';
import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';

import {
  createWorkshopPackageReleaseHttpHandlers,
} from './release-handlers';

export const workshopPackageReleaseHttpHandlers =
  createWorkshopPackageReleaseHttpHandlers({
    getModerationRequestService:
      getWorkshopPackageReleaseModerationRequestService,
    getReadRequestService: getWorkshopPackageReleaseReadRequestService,
    evaluateMutationRequest: evaluateWorkshopBrowserMutation,
    environment: process.env,
  });
