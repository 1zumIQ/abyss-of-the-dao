import { describe, expect, it, vi } from 'vitest';

import {
  loadPublishedCardManifestSnapshot,
  publishedCardCoreVersions,
  type PublishedCardManifestSnapshot,
} from '@daoyuan/catalog-data/workshop-card-manifests';

import { createPublishedTrustedCardManifestLoader } from './published-catalog';

describe('published trusted CardManifest loader', () => {
  it('loads nothing until first use and retries after a rejected load', async () => {
    const coreVersion = publishedCardCoreVersions[0];
    const snapshot = await loadPublishedCardManifestSnapshot(coreVersion);
    const loadSnapshot = vi.fn<(
      coreVersion: string,
    ) => Promise<PublishedCardManifestSnapshot>>()
      .mockRejectedValueOnce(new Error('transient CardManifest import failure'))
      .mockResolvedValue(snapshot);
    const loadCardManifests = createPublishedTrustedCardManifestLoader({
      coreVersions: [coreVersion],
      loadSnapshot,
    });

    expect(loadSnapshot).not.toHaveBeenCalled();
    await expect(loadCardManifests()).rejects.toThrow('transient CardManifest import failure');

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
