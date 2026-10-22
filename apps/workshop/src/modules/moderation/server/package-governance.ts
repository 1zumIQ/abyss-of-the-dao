import 'server-only';

import {
  requireWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import {
  listWorkshopPackageGovernanceQuerySchemaV1,
  workshopPackageGovernanceReadModelSchemaV1,
  type WorkshopPackageGovernanceReadModelV1,
} from '@/modules/moderation/domain';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

import { createDrizzleWorkshopPackageGovernancePersistence } from './drizzle-governance-persistence';
import type { WorkshopPackageGovernancePersistence } from './persistence';

const drizzlePersistence = createDrizzleWorkshopPackageGovernancePersistence();

/** `persistence` is overridden only by the Drizzle integration tests. */
export async function listWorkshopPublishedPackages(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  rawQuery: unknown,
  persistence: WorkshopPackageGovernancePersistence<WorkshopDatabaseTransaction> =
    drizzlePersistence,
): Promise<WorkshopPackageGovernanceReadModelV1> {
  requireWorkshopCapability(actor, 'moderate_packages');
  const query = listWorkshopPackageGovernanceQuerySchemaV1.parse(rawQuery);
  return workshopPackageGovernanceReadModelSchemaV1.parse(
    await persistence.listPublishedPackages(transaction, query),
  );
}
