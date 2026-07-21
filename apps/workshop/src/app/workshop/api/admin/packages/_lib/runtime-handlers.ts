import 'server-only';

import {
  getWorkshopModerationRequestService,
} from '@/modules/moderation/server';
import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';

import { createWorkshopModerationHttpHandlers } from './handlers';

export const workshopModerationHttpHandlers = createWorkshopModerationHttpHandlers({
  getRequestService: getWorkshopModerationRequestService,
  evaluateMutationRequest: evaluateWorkshopBrowserMutation,
  environment: process.env,
});
