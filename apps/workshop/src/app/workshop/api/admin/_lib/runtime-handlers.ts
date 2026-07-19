import 'server-only';

import { getWorkshopPublisherAdministrationRequestService } from '@/modules/identity/server';
import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';

import {
  createWorkshopPublisherAdminHttpHandlers,
} from './handlers';

export const workshopPublisherAdminHttpHandlers =
  createWorkshopPublisherAdminHttpHandlers({
    getRequestService: getWorkshopPublisherAdministrationRequestService,
    mutationBoundary: { evaluate: evaluateWorkshopBrowserMutation },
    environment: process.env,
  });
