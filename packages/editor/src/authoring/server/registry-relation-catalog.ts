import 'server-only';

import {
  type WorkshopRegistryCardCatalogLoader,
} from '@daoyuan/registry/server/card-catalog';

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

export function createWorkshopAuthoringRegistryRelationCatalog<Transaction>(
  lookup: WorkshopAuthoringRegistryRelationLookup<Transaction>,
  loadCardCatalog: WorkshopRegistryCardCatalogLoader,
): WorkshopAuthoringRelationCatalog<Transaction> {
  return Object.freeze({
    async areAvailableTargets(transaction, targetIds) {
      if (targetIds.length === 0) return true;
      const cardCatalog = await loadCardCatalog();
      const cardTargetIds = new Set(cardCatalog.flatMap(({ manifest }) => (
        manifest.components.map(({ id }) => id)
      )));
      const packageTargetIds = [...new Set(targetIds)]
        .filter((targetId) => !cardTargetIds.has(targetId))
        .sort();
      if (packageTargetIds.length === 0) return true;

      const availablePackageIds = new Set(
        await lookup.readAvailableTargetPackageIds(
          transaction,
          packageTargetIds,
        ),
      );
      return packageTargetIds.every((targetId) => availablePackageIds.has(targetId));
    },
  });
}
