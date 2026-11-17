import { describe, expect, it, vi } from 'vitest';

import {
  loadPublishedCardManifestSnapshot,
  type PublishedCardManifestSnapshot,
} from '@daoyuan/card-data/manifests';
import { CARD_MANIFEST_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';

import {
  createPublishedTrustedCardManifestLoader,
  createPublishedWorkshopTrustedCatalogLoader,
} from './published-catalog';

describe('published trusted CardManifest loader', () => {
  it('loads nothing until first use and retries after a rejected load', async () => {
    const coreVersion = CARD_MANIFEST_CORE_VERSIONS[0];
    const snapshot = await loadPublishedCardManifestSnapshot(coreVersion);
    const importFailure = new Error('transient CardManifest import failure');
    const loadSnapshot = vi.fn<(
      coreVersion: string,
    ) => Promise<PublishedCardManifestSnapshot>>()
      .mockRejectedValueOnce(importFailure)
      .mockResolvedValue(snapshot);
    const loadCardManifests = createPublishedTrustedCardManifestLoader({
      coreVersions: [coreVersion],
      loadSnapshot,
    });

    expect(loadSnapshot).not.toHaveBeenCalled();
    await expect(loadCardManifests()).rejects.toBe(importFailure);

    const recovered = loadCardManifests();
    await expect(recovered).resolves.toEqual([
      expect.objectContaining({
        coreVersion,
        cardManifestHash: snapshot.cardManifestHash,
      }),
    ]);
    expect(loadCardManifests()).toBe(recovered);
    expect(loadSnapshot).toHaveBeenCalledTimes(2);
  });
});

describe('published trusted catalog loader', () => {
  it('keeps full catalog uniqueness validation after package projection', async () => {
    const packageRecord = {
      availability: 'unavailable' as const,
      id: `mod:pub_v1_${'a'.repeat(32)}.duplicate`,
      type: 'mod' as const,
      reason: 'not_published' as const,
      releases: [],
    };
    const loadCatalog = createPublishedWorkshopTrustedCatalogLoader({
      loadTrustedPackages: async () => [packageRecord, packageRecord],
    });

    await expect(loadCatalog(undefined)).rejects.toMatchObject({
      issues: expect.arrayContaining([expect.objectContaining({ path: ['packages'] })]),
    });
  });
});
