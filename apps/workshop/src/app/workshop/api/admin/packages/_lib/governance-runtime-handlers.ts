import 'server-only';

import {
  getWorkshopPackageGovernanceRequestService,
} from '@/modules/moderation/server';

import { createWorkshopPackageGovernanceHttpHandlers } from './governance-handlers';

export const workshopPackageGovernanceHttpHandlers =
  createWorkshopPackageGovernanceHttpHandlers({
    getRequestService: getWorkshopPackageGovernanceRequestService,
    environment: process.env,
  });
