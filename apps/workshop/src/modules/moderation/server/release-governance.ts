import 'server-only';

import {
  requireWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import {
  listWorkshopPackageReleaseGovernanceQuerySchemaV1,
  workshopModerationPackageRecordIdSchema,
  workshopPackageReleaseGovernanceReadModelSchemaV1,
  type WorkshopPackageReleaseGovernanceReadModelV1,
} from '@/modules/moderation/domain';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

import {
  createDrizzleWorkshopPackageReleaseReadPersistence,
} from './drizzle-release-governance-persistence';
import type { WorkshopPackageReleaseReadPersistence } from './persistence';

const drizzlePersistence = createDrizzleWorkshopPackageReleaseReadPersistence();

/** Returns null when the published package does not exist. */
export async function readWorkshopPackageReleases(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  rawPackageRecordId: unknown,
  rawQuery: unknown,
  persistence: WorkshopPackageReleaseReadPersistence<WorkshopDatabaseTransaction> =
    drizzlePersistence,
): Promise<WorkshopPackageReleaseGovernanceReadModelV1 | null> {
  requireWorkshopCapability(actor, 'moderate_packages');
  const packageRecordId = workshopModerationPackageRecordIdSchema.parse(
    rawPackageRecordId,
  );
  const query = listWorkshopPackageReleaseGovernanceQuerySchemaV1.parse(rawQuery);
  const result = await persistence.readPackageReleases(
    transaction,
    packageRecordId,
    query,
  );
  return result === null
    ? null
    : workshopPackageReleaseGovernanceReadModelSchemaV1.parse(result);
}
