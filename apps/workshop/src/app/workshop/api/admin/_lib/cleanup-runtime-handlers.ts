import 'server-only';

import { createWorkshopRegistryBackedRequestIdentity } from '@/app/workshop/_lib/request-identity-runtime';
import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import {
  requirePrimaryAdministrationSession,
} from '@/modules/administration/server/access-policy';
import {
  createWorkshopCleanupAdministrationRuntime,
} from '@/modules/administration/server/cleanup-runtime';

import { createWorkshopCleanupAdministrationHttpHandlers } from './cleanup-handlers';

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();
const requestService = createWorkshopCleanupAdministrationRuntime(requestIdentity);

export const workshopCleanupAdministrationHttpHandlers =
  createWorkshopCleanupAdministrationHttpHandlers({
    getRequestService: () => requestService,
    requirePrimarySession: requirePrimaryAdministrationSession,
    evaluateMutationRequest: evaluateWorkshopBrowserMutation,
    environment: process.env,
  });
