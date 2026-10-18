import 'server-only';

import {
  getWorkshopPackageGovernanceRequestService,
} from '@/modules/moderation/server/governance-runtime';
import {
  requirePrimaryAdministrationSession,
} from '@/modules/administration/server/access-policy';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import { createWorkshopPackageGovernanceHttpHandlers } from './governance-handlers';

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

export const workshopPackageGovernanceHttpHandlers =
  createWorkshopPackageGovernanceHttpHandlers({
    getRequestService: () => getWorkshopPackageGovernanceRequestService(
      requestIdentity,
    ),
    requirePrimarySession: requirePrimaryAdministrationSession,
    environment: process.env,
  });
