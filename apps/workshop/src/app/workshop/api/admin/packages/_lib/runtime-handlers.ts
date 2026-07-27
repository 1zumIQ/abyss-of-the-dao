import 'server-only';

import {
  getWorkshopModerationRequestService,
} from '@/modules/moderation/server/runtime';
import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import {
  requirePrimaryAdministrationSession,
} from '@/modules/administration/server/access-policy';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import { createWorkshopModerationHttpHandlers } from './handlers';

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

export const workshopModerationHttpHandlers = createWorkshopModerationHttpHandlers({
  getRequestService: () => getWorkshopModerationRequestService(
    requestIdentity,
  ),
  requirePrimarySession: requirePrimaryAdministrationSession,
  evaluateMutationRequest: evaluateWorkshopBrowserMutation,
  environment: process.env,
});
