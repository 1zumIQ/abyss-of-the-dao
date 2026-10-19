import 'server-only';

import {
  createWorkshopPublisherAdministrationRuntime,
} from '@/modules/identity/server/publisher-administration-runtime';
import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import {
  requirePrimaryAdministrationSession,
} from '@/modules/administration/server/access-policy';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import {
  createWorkshopPublisherAdminHttpHandlers,
} from './handlers';

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();
/** Adapters are composed lazily, after the Workshop zone gate passes. */
let requestService:
  ReturnType<typeof createWorkshopPublisherAdministrationRuntime> | undefined;

export const workshopPublisherAdminHttpHandlers =
  createWorkshopPublisherAdminHttpHandlers({
    getRequestService: () => (
      requestService ??= createWorkshopPublisherAdministrationRuntime(
        requestIdentity,
      )
    ),
    requirePrimarySession: requirePrimaryAdministrationSession,
    mutationBoundary: { evaluate: evaluateWorkshopBrowserMutation },
    environment: process.env,
  });
