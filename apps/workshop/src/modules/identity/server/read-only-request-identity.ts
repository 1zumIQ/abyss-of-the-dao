import 'server-only';

import {
  createDrizzleReadOnlyProfilePersistence,
} from './drizzle-read-only-profile-persistence';
import {
  createWorkshopReadOnlyIdentityService,
  createWorkshopReadOnlyRequestIdentity,
  type WorkshopReadOnlyRequestIdentity,
} from './read-only-identity';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

/**
 * Read-only App Router identity. It resolves an existing actor in a read-only
 * transaction and never composes Registry projection or profile mutation code.
 */
export const workshopReadOnlyRequestIdentity:
  WorkshopReadOnlyRequestIdentity<WorkshopDatabaseTransaction> =
  createWorkshopReadOnlyRequestIdentity(
    createWorkshopReadOnlyIdentityService(
      createDrizzleReadOnlyProfilePersistence(),
    ),
  );
