import 'server-only';

import {
  createWorkshopRegistryAvailabilityGovernanceProducer,
} from '@/modules/registry/server/governance';
import { withWorkshopDb } from '@/platform/database/server';

import {
  createDrizzleProfilePersistence,
  type WorkshopDatabaseTransaction,
} from './drizzle-profile-persistence';
import type { WorkshopPublisherPublicProjectionProducer } from './profile-persistence';
import { createWorkshopIdentityService } from './profile-service';
import { createWorkshopRequestIdentity } from './request-actor';

let registryPublicProjectionProducer: ReturnType<
  typeof createWorkshopRegistryAvailabilityGovernanceProducer
> | undefined;

const publicProjectionProducer: WorkshopPublisherPublicProjectionProducer<
  WorkshopDatabaseTransaction
> = Object.freeze({
  prepareCurrentPublisherProfile(
    transaction: WorkshopDatabaseTransaction,
    publisherId: string,
  ) {
    registryPublicProjectionProducer ??=
      createWorkshopRegistryAvailabilityGovernanceProducer();
    return registryPublicProjectionProducer.prepareCurrentPublisherProfile(
      transaction,
      publisherId,
    );
  },
});

export const workshopIdentityService = createWorkshopIdentityService(
  createDrizzleProfilePersistence(
    withWorkshopDb,
    publicProjectionProducer,
  ),
);

export const workshopRequestIdentity = createWorkshopRequestIdentity(
  workshopIdentityService,
);
