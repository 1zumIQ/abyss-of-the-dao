import 'server-only';

import {
  getWorkshopPublisherAdministrationRequestService,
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

export const workshopPublisherAdminHttpHandlers =
  createWorkshopPublisherAdminHttpHandlers({
    getRequestService: () => getWorkshopPublisherAdministrationRequestService(
      requestIdentity,
    ),
    requirePrimarySession: requirePrimaryAdministrationSession,
    mutationBoundary: { evaluate: evaluateWorkshopBrowserMutation },
    environment: process.env,
  });
