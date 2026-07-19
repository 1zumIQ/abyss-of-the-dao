import 'server-only';

import {
  getWorkshopModerationRequestService,
} from '@/modules/moderation/server';
import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import { revalidatePath } from 'next/cache';

import { createWorkshopModerationHttpHandlers } from './handlers';

function refreshPublicPackageCache(): void {
  revalidatePath('/workshop');
  revalidatePath('/workshop/packages/[packageId]', 'page');
  revalidatePath('/workshop/publishers/[publisherId]', 'page');
}

export const workshopModerationHttpHandlers = createWorkshopModerationHttpHandlers({
  getRequestService: getWorkshopModerationRequestService,
  evaluateMutationRequest: evaluateWorkshopBrowserMutation,
  refreshPublicPackageCache,
  environment: process.env,
});
