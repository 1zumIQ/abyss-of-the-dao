import 'server-only';

import { workshopPackages } from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  and,
  asc,
  inArray,
  isNotNull,
  isNull,
} from 'drizzle-orm';

import type { WorkshopAuthoringRegistryRelationLookup } from './registry-relation-catalog';

export function createDrizzleWorkshopAuthoringRegistryRelationLookup():
WorkshopAuthoringRegistryRelationLookup<WorkshopDatabaseTransaction> {
  return Object.freeze({
    async readAvailableTargetPackageIds(transaction, packageIds) {
      const uniquePackageIds = [...new Set(packageIds)].sort();
      if (uniquePackageIds.length === 0) return [];

      const rows = await transaction.select({
        packageId: workshopPackages.packageId,
      }).from(workshopPackages).where(and(
        inArray(workshopPackages.packageId, uniquePackageIds),
        isNull(workshopPackages.deletedAt),
        isNotNull(workshopPackages.firstPublishedAt),
      )).orderBy(asc(workshopPackages.packageId));

      return rows.flatMap(({ packageId }) => packageId === null ? [] : [packageId]);
    },
  });
}
