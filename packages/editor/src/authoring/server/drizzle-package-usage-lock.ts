import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { workshopProfileUsage } from '@daoyuan/database/workshop/schema';
import {
  lockUsageLedgers,
  readPackageUsageProfileIds,
  type LockedUsageLedger,
} from '@daoyuan/assets/server/drizzle-persistence-primitives';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

type LockedWorkshopPackageUsage = Omit<LockedUsageLedger, 'profileId'>;

/**
 * Locks every profile usage row that package deletion can update through FK cascade triggers.
 * The package root remains the only deleted domain row; dependent facts are not walked here.
 */
export const lockWorkshopPackageUsage = Effect.fn('editor.lock-workshop-package-usage')(function* (
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
  requiredProfileIds: readonly string[] = [],
): Effect.fn.Return<ReadonlyMap<string, LockedWorkshopPackageUsage> | null, unknown> {
  const profileIds = yield* readPackageUsageProfileIds(transaction, packageRecordId, requiredProfileIds);
  const ledgers = yield* lockUsageLedgers(transaction, profileIds);
  return ledgers.size === profileIds.length ? ledgers : null;
});

/**
 * Locks one profile's usage row before a change to its content allocation.
 * Null means the profile has no usage ledger.
 */
export const lockWorkshopProfileUsage = Effect.fn('editor.lock-workshop-profile-usage')(function* (
  transaction: WorkshopDatabaseTransaction,
  profileId: string,
): Effect.fn.Return<LockedWorkshopPackageUsage | null, unknown> {
  const [usage] = yield* awaitPort(transaction
    .select({
      unpublishedContentBytes: workshopProfileUsage.unpublishedContentBytes,
      unpublishedPrivateBlobBytes: workshopProfileUsage.unpublishedPrivateBlobBytes,
      privateBlobReservedBytes: workshopProfileUsage.privateBlobReservedBytes,
    })
    .from(workshopProfileUsage)
    .where(eq(workshopProfileUsage.profileId, profileId))
    .for('update'));
  return usage ?? null;
});
