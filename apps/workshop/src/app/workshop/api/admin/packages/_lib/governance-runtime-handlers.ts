import 'server-only';

import {
  getWorkshopPackageGovernanceRequestService,
} from '@/modules/moderation/server';
import { requirePrimaryAdministrationSession } from '@/modules/administration/server';

import { createWorkshopPackageGovernanceHttpHandlers } from './governance-handlers';

export const workshopPackageGovernanceHttpHandlers =
  createWorkshopPackageGovernanceHttpHandlers({
    getRequestService: getWorkshopPackageGovernanceRequestService,
    requirePrimarySession: requirePrimaryAdministrationSession,
    environment: process.env,
  });
