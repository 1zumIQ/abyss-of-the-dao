import 'server-only';

import type {
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

import { createDrizzleWorkshopPackageGovernancePersistence } from './drizzle-governance-persistence';
import {
  createWorkshopPackageGovernanceRequestService,
  type WorkshopPackageGovernanceRequestService,
} from './governance-request-service';
import { createWorkshopPackageGovernanceService } from './governance-service';

export function createWorkshopPackageGovernanceRuntime(
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
): WorkshopPackageGovernanceRequestService {
  return createWorkshopPackageGovernanceRequestService(
    requestIdentity,
    createWorkshopPackageGovernanceService<WorkshopDatabaseTransaction>(
      createDrizzleWorkshopPackageGovernancePersistence(),
    ),
  );
}

let runtime: WorkshopPackageGovernanceRequestService | undefined;

/** Governance adapters are composed lazily only after the Workshop zone gate passes. */
export function getWorkshopPackageGovernanceRequestService(
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
): WorkshopPackageGovernanceRequestService {
  runtime ??= createWorkshopPackageGovernanceRuntime(requestIdentity);
  return runtime;
}
