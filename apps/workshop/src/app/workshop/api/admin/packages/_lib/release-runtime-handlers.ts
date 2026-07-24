import 'server-only';

import {
  getWorkshopPackageReleaseModerationRequestService,
  getWorkshopPackageReleaseReadRequestService,
} from '@/modules/moderation/server';
import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import { requirePrimaryAdministrationSession } from '@/modules/administration/server';

import {
  createWorkshopPackageReleaseHttpHandlers,
} from './release-handlers';

export const workshopPackageReleaseHttpHandlers =
  createWorkshopPackageReleaseHttpHandlers({
    getModerationRequestService:
      getWorkshopPackageReleaseModerationRequestService,
    getReadRequestService: getWorkshopPackageReleaseReadRequestService,
    requirePrimarySession: requirePrimaryAdministrationSession,
    evaluateMutationRequest: evaluateWorkshopBrowserMutation,
    environment: process.env,
  });
