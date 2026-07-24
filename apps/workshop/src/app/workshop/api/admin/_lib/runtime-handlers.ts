import 'server-only';

import { getWorkshopPublisherAdministrationRequestService } from '@/modules/identity/server';
import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import { requirePrimaryAdministrationSession } from '@/modules/administration/server';

import {
  createWorkshopPublisherAdminHttpHandlers,
} from './handlers';

export const workshopPublisherAdminHttpHandlers =
  createWorkshopPublisherAdminHttpHandlers({
    getRequestService: getWorkshopPublisherAdministrationRequestService,
    requirePrimarySession: requirePrimaryAdministrationSession,
    mutationBoundary: { evaluate: evaluateWorkshopBrowserMutation },
    environment: process.env,
  });
