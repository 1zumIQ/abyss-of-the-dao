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
