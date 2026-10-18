import 'server-only';

import {
  getWorkshopPublicationRequestService,
} from '@/modules/review/server/publication-request-runtime';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import {
  createWorkshopPublicationHttpHandlers,
} from './handlers';

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

export const workshopPublicationRetryHttpHandler =
  createWorkshopPublicationHttpHandlers({
    environment: process.env,
    getRequestService: () => getWorkshopPublicationRequestService(
      requestIdentity,
    ),
  }).retryPublication;
