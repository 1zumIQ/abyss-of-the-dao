import 'server-only';

import {
  hasWorkshopCapability,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/workshop-governance/identity/server';
import { readWorkshopCurrentActor } from '@daoyuan/workshop-governance/identity/server/drizzle-read-only-profile-persistence';
import {
  workshopPackages,
  workshopPublisherProfiles,
} from '@daoyuan/database/workshop/schema';
import { asc, eq, inArray } from 'drizzle-orm';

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
 * Locks the actor and owner profiles in profile ID order before the package row,
 * the order every moderation mutation uses, and re-checks the actor's capability
 * and the unlocked hint's type and owner under the lock. Moderation commands run
 * without an identity-held actor lock, so staff who own MODs and moderate each
 * other's packages cannot deadlock, and a ban or revocation stays serialized here.
 */
export async function lockPublishedPackage(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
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
  const profiles = await transaction.select({
    profileId: workshopPublisherProfiles.profileId,
    publisherId: workshopPublisherProfiles.publisherId,
    status: workshopPublisherProfiles.status,
  }).from(workshopPublisherProfiles).where(inArray(
    workshopPublisherProfiles.profileId,
    hint.ownerProfileId === null
      ? [actor.profileId]
      : [actor.profileId, hint.ownerProfileId],
  )).orderBy(asc(workshopPublisherProfiles.profileId)).for('update');
  const actorProfile = profiles.find(({ profileId }) => profileId === actor.profileId);
  const owner = profiles.find(({ profileId }) => profileId === hint.ownerProfileId) ?? null;
  if (
    actorProfile?.publisherId !== actor.publisherId
    || (hint.packageType === 'mod' && owner === null)
  ) {
    return Object.freeze({ status: 'integrity' });
  }
  if (!hasWorkshopCapability(
    await readWorkshopCurrentActor(transaction, actorProfile),
    'moderate_packages',
  )) {
    return Object.freeze({ status: 'not_found' });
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
