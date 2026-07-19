import 'server-only';

import {
  createDrizzleWorkshopRegistryPersistence,
  loadPublishedWorkshopRegistryCardCatalog,
  MAX_REGISTRY_TARGET_RELEASE_ROWS,
  type WorkshopRegistryCardCatalogLoader,
  type WorkshopRegistryPersistence,
} from '@/modules/registry/server';

import type { WorkshopAuthoringRelationCatalog } from './service';

export function createWorkshopAuthoringRegistryRelationCatalog<Transaction>(
  persistence: Pick<WorkshopRegistryPersistence<Transaction>, 'readTargetReleases'>,
  loadCardCatalog: WorkshopRegistryCardCatalogLoader,
): WorkshopAuthoringRelationCatalog<Transaction> {
  return Object.freeze({
    async areAvailableTargets(transaction, targetIds) {
      if (targetIds.length === 0) return true;
      const [cardCatalog, releases] = await Promise.all([
        loadCardCatalog(),
        persistence.readTargetReleases(
          transaction,
          MAX_REGISTRY_TARGET_RELEASE_ROWS + 1,
        ),
      ]);
      if (releases.length > MAX_REGISTRY_TARGET_RELEASE_ROWS) return false;
      const availableIds = new Set([
        ...cardCatalog.flatMap(({ manifest }) => (
          manifest.components.map(({ id }) => id)
        )),
        ...releases.map(({ packageId }) => packageId),
      ]);
      return targetIds.every((targetId) => availableIds.has(targetId));
    },
  });
}

export function createRuntimeWorkshopAuthoringRelationCatalog() {
  return createWorkshopAuthoringRegistryRelationCatalog(
    createDrizzleWorkshopRegistryPersistence(),
    loadPublishedWorkshopRegistryCardCatalog,
  );
}
