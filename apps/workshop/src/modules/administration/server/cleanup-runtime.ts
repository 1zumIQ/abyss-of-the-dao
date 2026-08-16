import 'server-only';

import type { WorkshopRequestIdentity } from '@/modules/identity/server';
import type { WorkshopDatabaseTransaction } from '@/platform/database/server/client';

import { createDrizzleWorkshopCleanupAdministrationPersistence } from './drizzle-cleanup-administration';
import { createWorkshopCleanupAdministrationRequestService } from './cleanup-request-service';

const persistence = createDrizzleWorkshopCleanupAdministrationPersistence();

export function createWorkshopCleanupAdministrationRuntime(
  identity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
) {
  return createWorkshopCleanupAdministrationRequestService({
    identity,
    persistence,
  });
}
