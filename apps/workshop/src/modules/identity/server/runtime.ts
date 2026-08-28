import 'server-only';

import { withWorkshopDb } from '@/platform/database/server';

import {
  createDrizzleProfilePersistence,
  type WorkshopDatabaseTransaction,
} from './drizzle-profile-persistence';
import type { WorkshopPublisherPublicProjectionProducer } from './profile-persistence';
import {
  createWorkshopIdentityService,
  type WorkshopIdentityService,
} from './profile-service';
import {
  createWorkshopRequestIdentity,
  type WorkshopReadOnlyRequestIdentity,
  type WorkshopRequestIdentity,
} from './request-actor';

export type WorkshopIdentityRuntime = Readonly<{
  identityService: WorkshopIdentityService<WorkshopDatabaseTransaction>;
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>
    & WorkshopReadOnlyRequestIdentity<WorkshopDatabaseTransaction>;
}>;

/**
 * Identity owns the public-projection port while the delivery composition root
 * supplies its concrete Registry adapter. Keeping that dependency explicit
 * preserves the same-transaction invariant without making Identity depend on
 * Registry runtime code.
 */
export function createWorkshopIdentityRuntime(
  publicProjectionProducer: WorkshopPublisherPublicProjectionProducer<
    WorkshopDatabaseTransaction
  >,
  deferRegistryRequest: (requestId: string) => void,
): WorkshopIdentityRuntime {
  const identityService = createWorkshopIdentityService(
    createDrizzleProfilePersistence(
      withWorkshopDb,
      publicProjectionProducer,
      deferRegistryRequest,
    ),
  );
  return Object.freeze({
    identityService,
    requestIdentity: createWorkshopRequestIdentity(identityService),
  });
}
