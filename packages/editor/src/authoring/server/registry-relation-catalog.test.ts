import { builtinDlcDefinitions } from '@daoyuan/content/workshop-identity';
import { describe, expect, it, vi } from 'vitest';

import {
  createWorkshopAuthoringRegistryRelationCatalog,
  type WorkshopAuthoringRegistryRelationLookup,
} from './registry-relation-catalog';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const availablePackageId = `mod:${publisherId}.available`;
const missingPackageId = `mod:${publisherId}.missing`;

function createLookup(
  available: (packageIds: readonly string[]) => readonly string[] = () => [],
) {
  return vi.fn<WorkshopAuthoringRegistryRelationLookup<void>['readAvailableTargetPackageIds']>(
    async (_transaction, packageIds) => available(packageIds),
  );
}

describe('Workshop authoring trusted relation catalog', () => {
  it('accepts an empty relation set without a database query', async () => {
    const readAvailableTargetPackageIds = createLookup();
    const catalog = createWorkshopAuthoringRegistryRelationCatalog<void>({ readAvailableTargetPackageIds });

    await expect(catalog.areAvailableTargets(undefined, [])).resolves.toBe(true);
    expect(readAvailableTargetPackageIds).not.toHaveBeenCalled();
  });

  it('accepts the core and its built-in DLCs without a package row', async () => {
    const readAvailableTargetPackageIds = createLookup();
    const catalog = createWorkshopAuthoringRegistryRelationCatalog<void>({ readAvailableTargetPackageIds });

    await expect(catalog.areAvailableTargets(undefined, ['daoyuan.core', builtinDlcDefinitions[0]!.packageId])).resolves.toBe(true);
    expect(readAvailableTargetPackageIds).not.toHaveBeenCalled();
  });

  it.each([
    'daoyuan.regex.workshop_character_injection',
    'daoyuan.worldbook.core.mvu',
    'daoyuan.realm.xuantian',
  ])('rejects the card component %s as a new relation target', async (componentId) => {
    const readAvailableTargetPackageIds = createLookup((packageIds) => packageIds);
    const catalog = createWorkshopAuthoringRegistryRelationCatalog<void>({ readAvailableTargetPackageIds });

    await expect(catalog.areAvailableTargets(undefined, ['daoyuan.core', componentId])).resolves.toBe(false);
    expect(readAvailableTargetPackageIds).not.toHaveBeenCalled();
  });

  it('queries only sorted, deduplicated package targets and fails closed for a miss', async () => {
    const readAvailableTargetPackageIds = createLookup((packageIds) => packageIds.filter(
      (packageId) => packageId !== missingPackageId,
    ));
    const catalog = createWorkshopAuthoringRegistryRelationCatalog<void>({ readAvailableTargetPackageIds });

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

  it('accepts daoyuan.core and published package targets when all exist', async () => {
    const catalog = createWorkshopAuthoringRegistryRelationCatalog<void>({
      readAvailableTargetPackageIds: createLookup((packageIds) => packageIds),
    });

    await expect(catalog.areAvailableTargets(
      undefined,
      ['daoyuan.core', availablePackageId],
    )).resolves.toBe(true);
  });
});
