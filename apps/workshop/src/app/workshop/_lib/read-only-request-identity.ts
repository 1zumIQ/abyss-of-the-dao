import 'server-only';

import { withWorkshopDb } from '@/platform/database';

import {
  createDrizzleReadOnlyProfilePersistence,
} from '@daoyuan/workshop-governance/identity/server/drizzle-read-only-profile-persistence';
import {
  createDrizzleWorkshopOperatorReadOnlyActors,
} from '@daoyuan/workshop-governance/identity/server/operator-profile';
import {
  createWorkshopReadOnlyIdentityService,
  createWorkshopReadOnlyRequestIdentity,
  type WorkshopReadOnlyRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/read-only-identity';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

/**
 * Read-only App Router identity. It resolves an existing actor, or the verified
 * operator Profile, in a read-only transaction and never composes Registry
 * projection or profile mutation code.
 */
export const workshopReadOnlyRequestIdentity:
  WorkshopReadOnlyRequestIdentity<WorkshopDatabaseTransaction> =
  createWorkshopReadOnlyRequestIdentity(
    createWorkshopReadOnlyIdentityService(
      createDrizzleReadOnlyProfilePersistence(withWorkshopDb),
    ),
    createDrizzleWorkshopOperatorReadOnlyActors(withWorkshopDb),
  );
