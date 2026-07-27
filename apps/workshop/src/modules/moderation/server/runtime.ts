import 'server-only';

import type {
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';
import {
  createWorkshopRegistryAvailabilityGovernanceProducer,
} from '@/modules/registry/server/governance';

import { createDrizzleWorkshopModerationPersistence } from './drizzle-persistence';
import {
  createWorkshopModerationRequestService,
  type WorkshopModerationRequestService,
} from './request-service';
import { createWorkshopModerationService } from './service';

export function createWorkshopModerationRuntime(
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
): WorkshopModerationRequestService {
  const moderation = createWorkshopModerationService<WorkshopDatabaseTransaction>(
    createDrizzleWorkshopModerationPersistence(
      createWorkshopRegistryAvailabilityGovernanceProducer(),
    ),
  );
  return createWorkshopModerationRequestService(
    requestIdentity,
    moderation,
  );
}

let runtime: WorkshopModerationRequestService | undefined;

/** Database adapters are composed lazily only after the Workshop zone gate passes. */
export function getWorkshopModerationRequestService(
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
): WorkshopModerationRequestService {
  runtime ??= createWorkshopModerationRuntime(requestIdentity);
  return runtime;
}
