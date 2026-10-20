import 'server-only';

import {
  withWorkshopDb,
} from '@/platform/database/server';

import type { WorkshopDatabaseTransaction } from '../drizzle-profile-persistence';
import { createDrizzleWorkshopPublisherAdministrationPersistence } from './drizzle-persistence';
import { createWorkshopPublisherAdministrationRequestService } from './request-service';
import { createWorkshopPublisherAdministrationService } from './service';
import type { WorkshopRequestIdentity } from '../request-actor';

function runWorkshopPublisherAdministrationTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return withWorkshopDb((database) => database.transaction(operation));
}

export function createWorkshopPublisherAdministrationRuntime(
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
) {
  return createWorkshopPublisherAdministrationRequestService(
    requestIdentity,
    createWorkshopPublisherAdministrationService(
      createDrizzleWorkshopPublisherAdministrationPersistence(),
    ),
    runWorkshopPublisherAdministrationTransaction,
  );
}
