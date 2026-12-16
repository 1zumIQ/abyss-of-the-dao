import 'server-only';

import {
  isActiveRelationTargetId,
  DAOYUAN_CORE_ID,
} from '@daoyuan/domain/resolution/historical-relations';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

export type WorkshopAuthoringRelationCatalog<Transaction> = Readonly<{
  areAvailableTargets: (
    transaction: Transaction,
    targetIds: readonly string[],
  ) => Promise<boolean>;
}>;

export type WorkshopAuthoringRegistryRelationLookup<Transaction> = Readonly<{
  readAvailableTargetPackageIds: (
    transaction: Transaction,
    packageIds: readonly string[],
  ) => Promise<readonly string[]>;
}>;

/**
 * New relations name only `daoyuan.core`, which the exact registered card
 * always supplies, and published packages. A card component is no relation
 * target: an existing Draft that still names one must replace it with core or
 * the official character-pool DLC before its relations save again.
 */
export function createWorkshopAuthoringRegistryRelationCatalog<Transaction>(
  lookup: WorkshopAuthoringRegistryRelationLookup<Transaction>,
): WorkshopAuthoringRelationCatalog<Transaction> {
  return Object.freeze({
    areAvailableTargets(transaction, targetIds) {
      return runPromise(Effect.gen(function* () {
        const uniqueTargetIds = [...new Set(targetIds)];
        if (!uniqueTargetIds.every(isActiveRelationTargetId)) return false;
        const packageTargetIds = uniqueTargetIds
          .filter((targetId) => targetId !== DAOYUAN_CORE_ID)
          .sort();
        if (packageTargetIds.length === 0) return true;

        const availablePackageIds = new Set(
          (yield* awaitPort(lookup.readAvailableTargetPackageIds(
            transaction,
            packageTargetIds,
          ))),
        );
        return packageTargetIds.every((targetId) => availablePackageIds.has(targetId));
      }));
    },
  });
}
