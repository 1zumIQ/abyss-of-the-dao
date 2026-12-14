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
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import type { WorkshopAuthoringRegistryRelationLookup } from './registry-relation-catalog';

export function createDrizzleWorkshopAuthoringRegistryRelationLookup():
WorkshopAuthoringRegistryRelationLookup<WorkshopDatabaseTransaction> {
  return Object.freeze({
    readAvailableTargetPackageIds(transaction, packageIds) {
      return runPromise(Effect.gen(function* () {
        const uniquePackageIds = [...new Set(packageIds)].sort();
        if (uniquePackageIds.length === 0) return [];

        const rows = yield* awaitPort(transaction.select({
          packageId: workshopPackages.packageId,
        }).from(workshopPackages).where(and(
          inArray(workshopPackages.packageId, uniquePackageIds),
          isNull(workshopPackages.deletedAt),
          isNotNull(workshopPackages.firstPublishedAt),
        )).orderBy(asc(workshopPackages.packageId)));

        return rows.flatMap(({ packageId }) => packageId === null ? [] : [packageId]);
      }));
    },
  });
}
