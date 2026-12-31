import { describe, expect, it, vi } from 'vitest';

import type {
  PublishedCardCoreSnapshot,
  PublishedCardManifestSnapshot,
} from '@daoyuan/card-data/manifests';

import { createPublishedWorkshopRegistryCardCatalogLoaders } from './card-catalog';

describe('published Workshop Registry CardManifest catalog wiring', () => {
  it('keeps full graph validation dormant when maintenance loads reviewed envelopes', async () => {
    const reviewed = Object.freeze({
      cardManifestHash: `sha256:${'a'.repeat(64)}`,
      published: { schemaVersion: 1, data: { coreVersion: '5.2.0' } },
      card: { coreVersion: '5.2.0' },
    }) as unknown as PublishedCardCoreSnapshot;
    const loadSnapshot = vi.fn<(
      coreVersion: string,
    ) => Promise<PublishedCardManifestSnapshot>>(async () => {
      throw new Error('full graph validation requires an exact package inventory');
    });
    const loadReviewedSnapshot = vi.fn(async () => reviewed);
    const loaders = createPublishedWorkshopRegistryCardCatalogLoaders({
      coreVersions: ['5.2.0'],
      loadSnapshot,
      loadReviewedSnapshot,
    });

    await expect(loaders.loadReviewedCardCatalog()).resolves.toEqual([reviewed]);
    expect(loadSnapshot).not.toHaveBeenCalled();
  });

  it('loads the catalog again after one version failed to load', async () => {
    const snapshot = Object.freeze({ card: { coreVersion: '5.2.0' } }) as unknown as PublishedCardCoreSnapshot;
    const failure = new Error('transient CardManifest import failure');
    const loadSnapshot = vi.fn(async () => snapshot).mockRejectedValueOnce(failure);
    const loaders = createPublishedWorkshopRegistryCardCatalogLoaders({
      coreVersions: ['5.2.0'],
      loadSnapshot,
      loadReviewedSnapshot: async () => snapshot,
    });

    await expect(loaders.loadCardCatalog()).rejects.toBe(failure);
    await expect(loaders.loadCardCatalog()).resolves.toEqual([snapshot]);
  });
});
