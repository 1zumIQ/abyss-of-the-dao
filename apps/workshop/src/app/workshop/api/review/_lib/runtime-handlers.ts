import 'server-only';

import {
  getWorkshopReviewOperationalRequestService,
} from '@/modules/authoring/server/rejected-revision-review-operational-runtime';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import { createWorkshopReviewHttpHandlers } from './handlers';

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

export const workshopReviewHttpHandlers = createWorkshopReviewHttpHandlers({
  getRequestService: () => getWorkshopReviewOperationalRequestService(
    requestIdentity,
  ),
  environment: process.env,
});
