import { describe, expect, it, vi } from 'vitest';

import type {
  WorkshopRegistryCardCatalogLoader,
} from '@daoyuan/registry/server/card-catalog';

import {
  createWorkshopAuthoringRegistryRelationCatalog,
  type WorkshopAuthoringRegistryRelationLookup,
} from './registry-relation-catalog';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const availablePackageId = `mod:${publisherId}.available`;
const missingPackageId = `mod:${publisherId}.missing`;

function createCardCatalogLoader(
  componentIds: readonly string[] = ['daoyuan.core'],
) {
  return vi.fn<WorkshopRegistryCardCatalogLoader>(async () => [{
    cardManifestHash: `sha256:${'a'.repeat(64)}`,
    manifest: {
      components: componentIds.map((id) => ({ id })),
    },
  }] as never);
}

describe('Workshop authoring trusted relation catalog', () => {
  it('accepts an empty relation set without loading either catalog', async () => {
    const readAvailableTargetPackageIds = vi.fn<
      WorkshopAuthoringRegistryRelationLookup<void>['readAvailableTargetPackageIds']
    >(async () => []);
    const loadCardCatalog = createCardCatalogLoader();
    const catalog = createWorkshopAuthoringRegistryRelationCatalog<void>(
      { readAvailableTargetPackageIds },
      loadCardCatalog,
    );

    await expect(catalog.areAvailableTargets(undefined, [])).resolves.toBe(true);
    expect(loadCardCatalog).not.toHaveBeenCalled();
    expect(readAvailableTargetPackageIds).not.toHaveBeenCalled();
  });

  it('resolves CardManifest component targets locally without a database query', async () => {
    const readAvailableTargetPackageIds = vi.fn<
      WorkshopAuthoringRegistryRelationLookup<void>['readAvailableTargetPackageIds']
    >(async () => []);
    const loadCardCatalog = createCardCatalogLoader([
      'daoyuan.core',
      'daoyuan.extension',
    ]);
    const catalog = createWorkshopAuthoringRegistryRelationCatalog<void>(
      { readAvailableTargetPackageIds },
      loadCardCatalog,
    );

    await expect(catalog.areAvailableTargets(
      undefined,
      ['daoyuan.extension', 'daoyuan.core', 'daoyuan.core'],
    )).resolves.toBe(true);
    expect(loadCardCatalog).toHaveBeenCalledOnce();
    expect(readAvailableTargetPackageIds).not.toHaveBeenCalled();
  });

  it('queries only sorted, deduplicated non-Card targets and fails closed for a miss', async () => {
    const readAvailableTargetPackageIds = vi.fn<
      WorkshopAuthoringRegistryRelationLookup<void>['readAvailableTargetPackageIds']
    >(async (_transaction, packageIds) => packageIds.filter(
      (packageId) => packageId !== missingPackageId,
    ));
    const catalog = createWorkshopAuthoringRegistryRelationCatalog<void>(
      { readAvailableTargetPackageIds },
      createCardCatalogLoader(),
    );

    await expect(catalog.areAvailableTargets(
      undefined,
      [
        missingPackageId,
        'daoyuan.core',
        availablePackageId,
        missingPackageId,
        availablePackageId,
      ],
    )).resolves.toBe(false);
    expect(readAvailableTargetPackageIds).toHaveBeenCalledOnce();
    expect(readAvailableTargetPackageIds).toHaveBeenCalledWith(undefined, [
      availablePackageId,
      missingPackageId,
    ]);
  });

  it('accepts mixed CardManifest and published package targets when all exist', async () => {
    const readAvailableTargetPackageIds = vi.fn<
      WorkshopAuthoringRegistryRelationLookup<void>['readAvailableTargetPackageIds']
    >(async (_transaction, packageIds) => packageIds);
    const catalog = createWorkshopAuthoringRegistryRelationCatalog<void>(
      { readAvailableTargetPackageIds },
      createCardCatalogLoader(),
    );

    await expect(catalog.areAvailableTargets(
      undefined,
      ['daoyuan.core', availablePackageId],
    )).resolves.toBe(true);
  });
});
