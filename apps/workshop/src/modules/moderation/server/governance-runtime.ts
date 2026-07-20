import 'server-only';

import {
  workshopRequestIdentity,
  type WorkshopDatabaseTransaction,
} from '@/modules/identity/server';

import { createDrizzleWorkshopPackageGovernancePersistence } from './drizzle-governance-persistence';
import {
  createWorkshopPackageGovernanceRequestService,
  type WorkshopPackageGovernanceRequestService,
} from './governance-request-service';
import { createWorkshopPackageGovernanceService } from './governance-service';

export function createWorkshopPackageGovernanceRuntime():
WorkshopPackageGovernanceRequestService {
  return createWorkshopPackageGovernanceRequestService(
    workshopRequestIdentity,
    createWorkshopPackageGovernanceService<WorkshopDatabaseTransaction>(
      createDrizzleWorkshopPackageGovernancePersistence(),
    ),
  );
}

let runtime: WorkshopPackageGovernanceRequestService | undefined;

/** Governance adapters are composed lazily only after the Workshop zone gate passes. */
export function getWorkshopPackageGovernanceRequestService():
WorkshopPackageGovernanceRequestService {
  runtime ??= createWorkshopPackageGovernanceRuntime();
  return runtime;
}
