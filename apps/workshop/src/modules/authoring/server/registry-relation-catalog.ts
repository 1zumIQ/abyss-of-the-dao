import 'server-only';

import {
  createDrizzleWorkshopRegistryPersistence,
  loadPublishedWorkshopRegistryCardCatalog,
  type WorkshopRegistryCardCatalogLoader,
  type WorkshopRegistryPersistence,
} from '@/modules/registry/server';

import type { WorkshopAuthoringRelationCatalog } from './service';

export function createWorkshopAuthoringRegistryRelationCatalog<Transaction>(
  persistence: Pick<
    WorkshopRegistryPersistence<Transaction>,
    'readAvailableTargetPackageIds'
  >,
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
        await persistence.readAvailableTargetPackageIds(
          transaction,
          packageTargetIds,
        ),
      );
      return packageTargetIds.every((targetId) => availablePackageIds.has(targetId));
    },
  });
}

export function createRuntimeWorkshopAuthoringRelationCatalog() {
  return createWorkshopAuthoringRegistryRelationCatalog(
    createDrizzleWorkshopRegistryPersistence(),
    loadPublishedWorkshopRegistryCardCatalog,
  );
}
