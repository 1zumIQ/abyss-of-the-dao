import 'server-only';

import {
  getWorkshopPublicationStatusRequestService,
} from '@/modules/review/server/publication-status-runtime';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import {
  createWorkshopPublicationHttpHandlers,
} from './handlers';

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

export const workshopPublicationHttpHandlers = createWorkshopPublicationHttpHandlers({
  environment: process.env,
  getRequestService: () => getWorkshopPublicationStatusRequestService(
    requestIdentity,
  ),
});
