import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopPrivateImageObjects,
  workshopProfileUsage,
} from '@daoyuan/database/workshop/schema';
import { asc, eq, inArray } from 'drizzle-orm';

type LockedWorkshopPackageUsage = Readonly<{
  unpublishedContentBytes: number;
  unpublishedPrivateBlobBytes: number;
  privateBlobReservedBytes: number;
}>;

/**
 * Locks every profile usage row that package deletion can update through FK cascade triggers.
 * The package root remains the only deleted domain row; dependent facts are not walked here.
 */
export async function lockWorkshopPackageUsage(
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
  requiredProfileIds: readonly string[] = [],
): Promise<ReadonlyMap<string, LockedWorkshopPackageUsage> | null> {
  const owners = await transaction
    .selectDistinct({ profileId: workshopPrivateImageObjects.ownerProfileId })
    .from(workshopPrivateImageObjects)
    .where(eq(workshopPrivateImageObjects.packageRecordId, packageRecordId));
  const profileIds = [...new Set([
    ...requiredProfileIds,
    ...owners.map(({ profileId }) => profileId),
  ])].sort();
  if (profileIds.length === 0) return new Map();

  const usageRows = await transaction
    .select({
      profileId: workshopProfileUsage.profileId,
      unpublishedContentBytes: workshopProfileUsage.unpublishedContentBytes,
      unpublishedPrivateBlobBytes: workshopProfileUsage.unpublishedPrivateBlobBytes,
      privateBlobReservedBytes: workshopProfileUsage.privateBlobReservedBytes,
    })
    .from(workshopProfileUsage)
    .where(inArray(workshopProfileUsage.profileId, profileIds))
    .orderBy(asc(workshopProfileUsage.profileId))
    .for('update');
  if (usageRows.length !== profileIds.length) return null;
  return new Map(usageRows.map(({ profileId, ...usage }) => [profileId, usage]));
}

/**
 * Locks one profile's usage row before a change to its content allocation.
 * Null means the profile has no usage ledger.
 */
export async function lockWorkshopProfileUsage(
  transaction: WorkshopDatabaseTransaction,
  profileId: string,
): Promise<LockedWorkshopPackageUsage | null> {
  const [usage] = await transaction
    .select({
      unpublishedContentBytes: workshopProfileUsage.unpublishedContentBytes,
      unpublishedPrivateBlobBytes: workshopProfileUsage.unpublishedPrivateBlobBytes,
      privateBlobReservedBytes: workshopProfileUsage.privateBlobReservedBytes,
    })
    .from(workshopProfileUsage)
    .where(eq(workshopProfileUsage.profileId, profileId))
    .for('update');
  return usage ?? null;
}
