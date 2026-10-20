import 'server-only';

import type { WorkshopRequestIdentity } from '@/modules/identity/server';
import type { WorkshopDatabaseTransaction } from '@/platform/database/server/client';

import { createDrizzleWorkshopCleanupAdministrationPersistence } from './drizzle-persistence';
import { createWorkshopCleanupAdministrationRequestService } from './request-service';

const persistence = createDrizzleWorkshopCleanupAdministrationPersistence();

export function createWorkshopCleanupAdministrationRuntime(
  identity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
) {
  return createWorkshopCleanupAdministrationRequestService({
    identity,
    persistence,
  });
}
