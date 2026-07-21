import 'server-only';

import {
  workshopRequestIdentity,
  type WorkshopDatabaseTransaction,
} from '@/modules/identity/server';
import {
  createWorkshopRegistryAvailabilityGovernanceProducer,
} from '@/modules/registry/server';

import { createDrizzleWorkshopModerationPersistence } from './drizzle-persistence';
import {
  createWorkshopModerationRequestService,
  type WorkshopModerationRequestService,
} from './request-service';
import { createWorkshopModerationService } from './service';

export function createWorkshopModerationRuntime(): WorkshopModerationRequestService {
  const moderation = createWorkshopModerationService<WorkshopDatabaseTransaction>(
    createDrizzleWorkshopModerationPersistence(
      createWorkshopRegistryAvailabilityGovernanceProducer(),
    ),
  );
  return createWorkshopModerationRequestService(
    workshopRequestIdentity,
    moderation,
  );
}

let runtime: WorkshopModerationRequestService | undefined;

/** Database adapters are composed lazily only after the Workshop zone gate passes. */
export function getWorkshopModerationRequestService(): WorkshopModerationRequestService {
  runtime ??= createWorkshopModerationRuntime();
  return runtime;
}
