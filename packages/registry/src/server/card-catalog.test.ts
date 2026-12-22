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

    const first = loaders.loadReviewedCardCatalog();
    expect(loaders.loadReviewedCardCatalog()).toBe(first);
    await expect(first).resolves.toEqual([reviewed]);
    expect(loadReviewedSnapshot).toHaveBeenCalledOnce();
    expect(loadSnapshot).not.toHaveBeenCalled();
  });
});
