import 'server-only';

import {
  createWorkshopPackageGovernanceRuntime,
} from '@/modules/moderation/server/governance-runtime';
import {
  requirePrimaryAdministrationSession,
} from '@/modules/administration/server/access-policy';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import { createWorkshopPackageGovernanceHttpHandlers } from './governance-handlers';

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();
/** Adapters are composed lazily, after the Workshop zone gate passes. */
let requestService: ReturnType<typeof createWorkshopPackageGovernanceRuntime> | undefined;

export const workshopPackageGovernanceHttpHandlers =
  createWorkshopPackageGovernanceHttpHandlers({
    getRequestService: () => (
      requestService ??= createWorkshopPackageGovernanceRuntime(requestIdentity)
    ),
    requirePrimarySession: requirePrimaryAdministrationSession,
    environment: process.env,
  });
