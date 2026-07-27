import 'server-only';

import {
  getWorkshopReviewRequestService,
} from '@/modules/authoring/server/rejected-revision-review-runtime';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import { createWorkshopReviewHttpHandlers } from './handlers';

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

export const workshopReviewDecisionHttpHandler = createWorkshopReviewHttpHandlers({
  getRequestService: () => getWorkshopReviewRequestService(
    requestIdentity,
  ),
  environment: process.env,
}).decide;
