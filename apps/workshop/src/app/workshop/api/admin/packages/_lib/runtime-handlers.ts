import 'server-only';

import {
  createWorkshopModerationRuntime,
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
/** Adapters are composed lazily, after the Workshop zone gate passes. */
let requestService: ReturnType<typeof createWorkshopModerationRuntime> | undefined;

export const workshopModerationHttpHandlers = createWorkshopModerationHttpHandlers({
  getRequestService: () => (
    requestService ??= createWorkshopModerationRuntime(requestIdentity)
  ),
  requirePrimarySession: requirePrimaryAdministrationSession,
  evaluateMutationRequest: evaluateWorkshopBrowserMutation,
  environment: process.env,
});
