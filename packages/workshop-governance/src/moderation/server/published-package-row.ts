import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/workshop-governance/identity/server';
import {
  workshopPackages,
  workshopPublisherProfiles,
} from '@daoyuan/database/workshop/schema';
import { eq } from 'drizzle-orm';

export type WorkshopPackageModerationRow = Readonly<{
  packageRecordId: string;
  packageId: string | null;
  packageType: 'dlc' | 'mod';
  ownerProfileId: string | null;
  firstPublishedAt: Date | null;
  deletedAt: Date | null;
  deletedByProfileId: string | null;
  availabilityRevision: number;
  availabilityUpdatedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}>;

export const packageModerationRowProjection = Object.freeze({
  packageRecordId: workshopPackages.packageRecordId,
  packageId: workshopPackages.packageId,
  packageType: workshopPackages.type,
  ownerProfileId: workshopPackages.ownerProfileId,
  firstPublishedAt: workshopPackages.firstPublishedAt,
  deletedAt: workshopPackages.deletedAt,
  deletedByProfileId: workshopPackages.deletedByProfileId,
  availabilityRevision: workshopPackages.availabilityRevision,
  availabilityUpdatedAt: workshopPackages.availabilityUpdatedAt,
  createdAt: workshopPackages.createdAt,
  updatedAt: workshopPackages.updatedAt,
});

type LockedPublishedPackage =
  | Readonly<{ status: 'found'; row: WorkshopPackageModerationRow }>
  | Readonly<{ status: 'not_found' }>
  | Readonly<{ status: 'integrity' }>;

/**
 * Locks the owner profile before the package row, the order every moderation
 * mutation uses, and re-checks the unlocked hint's type and owner under the lock.
 */
export async function lockPublishedPackage(
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
): Promise<LockedPublishedPackage> {
  const [hint] = await transaction.select({
    packageType: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
    packageId: workshopPackages.packageId,
    firstPublishedAt: workshopPackages.firstPublishedAt,
  }).from(workshopPackages).where(eq(
    workshopPackages.packageRecordId,
    packageRecordId,
  ));
  if (!hint || hint.firstPublishedAt === null || hint.packageId === null) {
    return Object.freeze({ status: 'not_found' });
  }
  if (
    (hint.packageType === 'mod' && hint.ownerProfileId === null)
    || (hint.packageType === 'dlc' && hint.ownerProfileId !== null)
  ) {
    return Object.freeze({ status: 'integrity' });
  }
  const owner = hint.ownerProfileId === null
    ? null
    : (await transaction.select({
        profileId: workshopPublisherProfiles.profileId,
      }).from(workshopPublisherProfiles).where(eq(
        workshopPublisherProfiles.profileId,
        hint.ownerProfileId,
      )).for('update'))[0] ?? null;
  if (hint.packageType === 'mod' && owner === null) {
    return Object.freeze({ status: 'integrity' });
  }

  const [row] = await transaction.select(packageModerationRowProjection)
    .from(workshopPackages)
    .where(eq(workshopPackages.packageRecordId, packageRecordId))
    .for('update');

  if (!row || row.firstPublishedAt === null || row.packageId === null) {
    return Object.freeze({ status: 'not_found' });
  }
  if (
    row.packageType !== hint.packageType
    || row.ownerProfileId !== (owner?.profileId ?? null)
  ) {
    return Object.freeze({ status: 'integrity' });
  }
  return Object.freeze({ status: 'found', row });
}
