import 'server-only';

import {
  requireWorkshopCapability,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  type ListWorkshopPackageGovernanceQueryV1,
  type WorkshopPackageGovernanceReadModelV1,
} from '@daoyuan/workshop-governance/moderation/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { createDrizzleWorkshopPackageGovernancePersistence } from './drizzle-governance-persistence';
import type { WorkshopPackageGovernancePersistence } from './persistence';

const drizzlePersistence = createDrizzleWorkshopPackageGovernancePersistence();

/** `persistence` is overridden only by the Drizzle integration tests. */
export function listWorkshopPublishedPackages(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  query: ListWorkshopPackageGovernanceQueryV1,
  persistence: WorkshopPackageGovernancePersistence<WorkshopDatabaseTransaction> =
    drizzlePersistence,
): Promise<WorkshopPackageGovernanceReadModelV1> {
  return runPromise(Effect.gen(function* () {
    requireWorkshopCapability(actor, 'moderate_packages');
    // The persistence adapter validates the read model it builds from rows.
    return yield* awaitPort(persistence.listPublishedPackages(transaction, query));
  }));
}
