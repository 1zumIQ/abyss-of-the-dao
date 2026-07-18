import 'server-only';

import { getWorkshopReviewRequestService } from '@/modules/review/server';

import { createWorkshopReviewHttpHandlers } from './handlers';

export const workshopReviewHttpHandlers = createWorkshopReviewHttpHandlers({
  getRequestService: getWorkshopReviewRequestService,
  environment: process.env,
});
