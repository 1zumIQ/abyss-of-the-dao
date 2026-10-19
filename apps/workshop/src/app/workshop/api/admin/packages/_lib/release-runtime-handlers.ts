import 'server-only';

import {
  createWorkshopPackageReleaseModerationRuntime,
  createWorkshopPackageReleaseReadRuntime,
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
/** Adapters are composed lazily, after the Workshop zone gate passes. */
let moderationService:
  ReturnType<typeof createWorkshopPackageReleaseModerationRuntime> | undefined;
let readService:
  ReturnType<typeof createWorkshopPackageReleaseReadRuntime> | undefined;

export const workshopPackageReleaseHttpHandlers =
  createWorkshopPackageReleaseHttpHandlers({
    getModerationRequestService: () => (
      moderationService ??= createWorkshopPackageReleaseModerationRuntime(
        requestIdentity,
      )
    ),
    getReadRequestService: () => (
      readService ??= createWorkshopPackageReleaseReadRuntime(requestIdentity)
    ),
    requirePrimarySession: requirePrimaryAdministrationSession,
    evaluateMutationRequest: evaluateWorkshopBrowserMutation,
    environment: process.env,
  });
