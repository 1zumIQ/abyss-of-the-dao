import 'server-only';

import {
  hasWorkshopCapability,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { lockWorkshopActorWithProfile } from '@daoyuan/workshop-governance/identity/server/actor-profile-lock';
import { workshopPackages } from '@daoyuan/database/workshop/schema';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

export type WorkshopPackageModerationRow = Readonly<{
  packageRecordId: string;
  packageId: string | null;
  packageType: WorkshopPackageType;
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
export const lockPublishedPackage = Effect.fn('governance.lock-published-package')(function* (
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  packageRecordId: string,
): Effect.fn.Return<LockedPublishedPackage, unknown> {
  const [hint] = yield* awaitPort(transaction.select({
    packageType: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
    packageId: workshopPackages.packageId,
    firstPublishedAt: workshopPackages.firstPublishedAt,
  }).from(workshopPackages).where(eq(
    workshopPackages.packageRecordId,
    packageRecordId,
  )));
  if (!hint || hint.firstPublishedAt === null || hint.packageId === null) {
    return Object.freeze({ status: 'not_found' });
  }
  if (
    (hint.packageType === 'mod' && hint.ownerProfileId === null)
    || (hint.packageType === 'dlc' && hint.ownerProfileId !== null)
  ) {
    return Object.freeze({ status: 'integrity' });
  }
  const locked = yield* lockWorkshopActorWithProfile(transaction, actor, hint.ownerProfileId);
  if (!locked || (hint.packageType === 'mod' && !locked.otherProfileFound)) {
    return Object.freeze({ status: 'integrity' });
  }
  if (!hasWorkshopCapability(locked.actor, 'moderate_packages')) {
    return Object.freeze({ status: 'not_found' });
  }

  const [row] = yield* awaitPort(transaction.select(packageModerationRowProjection)
    .from(workshopPackages)
    .where(eq(workshopPackages.packageRecordId, packageRecordId))
    .for('update'));

  if (!row || row.firstPublishedAt === null || row.packageId === null) {
    return Object.freeze({ status: 'not_found' });
  }
  if (
    row.packageType !== hint.packageType
    || row.ownerProfileId !== hint.ownerProfileId
  ) {
    return Object.freeze({ status: 'integrity' });
  }
  return Object.freeze({ status: 'found', row });
});
