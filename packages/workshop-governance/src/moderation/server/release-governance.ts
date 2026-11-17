import 'server-only';

import {
  requireWorkshopCapability,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import {
  listWorkshopPackageReleaseGovernanceQuerySchemaV1,
  workshopModerationPackageRecordIdSchema,
  workshopPackageReleaseGovernancePackageSchemaV1,
  workshopPackageReleaseGovernanceReadModelSchemaV1,
  type WorkshopPackageReleaseGovernanceReadModelV1,
} from '@daoyuan/workshop-governance/moderation/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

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

/**
 * The work a work page heads with, the same read as its versions page without the versions.
 * Returns null when the published package does not exist.
 */
export async function readWorkshopPackageReleaseGovernancePackage(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  rawPackageRecordId: unknown,
  persistence: WorkshopPackageReleaseReadPersistence<WorkshopDatabaseTransaction> =
    drizzlePersistence,
): Promise<WorkshopPackageReleaseGovernanceReadModelV1['package'] | null> {
  requireWorkshopCapability(actor, 'moderate_packages');
  const packageRecordId = workshopModerationPackageRecordIdSchema.parse(
    rawPackageRecordId,
  );
  const result = await persistence.readPackage(transaction, packageRecordId);
  return result === null
    ? null
    : workshopPackageReleaseGovernancePackageSchemaV1.parse(result);
}

/**
 * The record ID of the published work a package ID names, for addresses that still carry the
 * package ID. Returns null when no published work has it.
 */
export async function findWorkshopPackageRecordId(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  rawPackageId: unknown,
  persistence: WorkshopPackageReleaseReadPersistence<WorkshopDatabaseTransaction> =
    drizzlePersistence,
): Promise<string | null> {
  requireWorkshopCapability(actor, 'moderate_packages');
  const packageId = packageIdSchemaV1.parse(rawPackageId);
  return persistence.findPackageRecordId(transaction, packageId);
}
