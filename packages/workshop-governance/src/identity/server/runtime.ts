import 'server-only';

import type { WorkshopDatabaseExecutor } from '@daoyuan/database/workshop/contract';
import type { WorkshopRequestAdmission } from './read-only-identity';

import {
  createDrizzleProfilePersistence,
  type WorkshopDatabaseTransaction,
} from './drizzle-profile-persistence';
import { createDrizzleWorkshopOperatorActors } from './operator-profile';
import type { WorkshopPublisherPublicProjectionProducer } from './profile-persistence';
import {
  createWorkshopIdentityService,
  type WorkshopIdentityService,
} from './profile-service';
import {
  createWorkshopRequestIdentity,
  type WorkshopCallerLockedRequestIdentity,
  type WorkshopReadOnlyRequestIdentity,
  type WorkshopRequestIdentity,
} from './request-actor';

type WorkshopIdentityRuntime = Readonly<{
  identityService: WorkshopIdentityService<WorkshopDatabaseTransaction>;
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>
    & WorkshopCallerLockedRequestIdentity<WorkshopDatabaseTransaction>
    & WorkshopReadOnlyRequestIdentity<WorkshopDatabaseTransaction>;
}>;

/**
 * Identity owns the public-projection port while the delivery composition root
 * supplies its concrete Registry adapter. Keeping that dependency explicit
 * preserves the same-transaction invariant without making Identity depend on
 * Registry runtime code.
 */
export function createWorkshopIdentityRuntime(
  execute: WorkshopDatabaseExecutor,
  publicProjectionProducer: WorkshopPublisherPublicProjectionProducer<
    WorkshopDatabaseTransaction
  >,
  deferRegistryRequest: (requestId: string) => void,
  admit?: WorkshopRequestAdmission,
): WorkshopIdentityRuntime {
  const identityService = createWorkshopIdentityService(
    createDrizzleProfilePersistence(
      execute,
      publicProjectionProducer,
      deferRegistryRequest,
    ),
  );
  return Object.freeze({
    identityService,
    requestIdentity: createWorkshopRequestIdentity(
      identityService,
      createDrizzleWorkshopOperatorActors(execute),
      admit,
    ),
  });
}
