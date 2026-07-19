import { describe, expect, it, jest } from '@jest/globals';

import type { WorkshopRegistryPersistence } from '@/modules/registry/server';

import { createWorkshopAuthoringRegistryRelationCatalog } from './registry-relation-catalog';

describe('Workshop authoring trusted relation catalog', () => {
  it('requires every declared target to be present in the trusted Registry projection', async () => {
    const readTargetReleases = jest.fn<
      WorkshopRegistryPersistence<void>['readTargetReleases']
    >(async () => []);
    const catalog = createWorkshopAuthoringRegistryRelationCatalog<void>(
      { readTargetReleases },
      async () => [{
        cardManifestHash: `sha256:${'a'.repeat(64)}`,
        manifest: { components: [{ id: 'daoyuan.core' }] },
      }] as never,
    );

    await expect(catalog.areAvailableTargets(undefined, [])).resolves.toBe(true);
    await expect(catalog.areAvailableTargets(undefined, ['daoyuan.core'])).resolves.toBe(true);
    await expect(catalog.areAvailableTargets(
      undefined,
      ['daoyuan.core', `mod:pub_v1_${'a'.repeat(32)}.missing`],
    )).resolves.toBe(false);
    expect(readTargetReleases).toHaveBeenCalledTimes(2);
  });
});
