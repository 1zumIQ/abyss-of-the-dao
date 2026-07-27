import 'server-only';

import {
  getWorkshopPackageReleaseModerationRequestService,
  getWorkshopPackageReleaseReadRequestService,
} from '@/modules/moderation/server/release-runtime';
import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import {
  requirePrimaryAdministrationSession,
} from '@/modules/administration/server/access-policy';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import {
  createWorkshopPackageReleaseHttpHandlers,
} from './release-handlers';

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

export const workshopPackageReleaseHttpHandlers =
  createWorkshopPackageReleaseHttpHandlers({
    getModerationRequestService:
      () => getWorkshopPackageReleaseModerationRequestService(
        requestIdentity,
      ),
    getReadRequestService: () => getWorkshopPackageReleaseReadRequestService(
      requestIdentity,
    ),
    requirePrimarySession: requirePrimaryAdministrationSession,
    evaluateMutationRequest: evaluateWorkshopBrowserMutation,
    environment: process.env,
  });
