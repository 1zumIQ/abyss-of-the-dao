// @vitest-environment node

import { describe, expect, it } from 'vitest';

import { REGISTERED_VERSION_KEYS, type ConcreteVersionKey } from '@daoyuan/content/versioning';
import { getServerCatalogSearchProvider, type CatalogSearchAssets } from '@daoyuan/data/search';
import { generatedCatalogSource } from '@daoyuan/data/testing/generated-catalog';
import { generatedCatalogSearchAssets } from '@daoyuan/data/testing/search-assets';

/** One request's Lore search, as agent search runs it. */
async function searchLore(version: ConcreteVersionKey, assets: CatalogSearchAssets) {
  const { entries } = await generatedCatalogSource.loadLoreIndex(version);
  const provider = await getServerCatalogSearchProvider(
    assets,
    { sourceVersion: version, scope: 'lore' },
    entries.map(({ id }) => `lore:${id}`),
  );
  return provider.search('境界', new AbortController().signal);
}

function countedAssets() {
  const reads: ConcreteVersionKey[] = [];
  const assets: CatalogSearchAssets = {
    ...generatedCatalogSearchAssets,
    loadArtifact(version, ...rest) {
      reads.push(version);
      return generatedCatalogSearchAssets.loadArtifact(version, ...rest);
    },
  };
  return { assets, reads };
}

describe('server catalog search providers', () => {
  it('answers a request while an earlier one never finishes loading the same index', async () => {
    let started = () => {};
    const loading = new Promise<void>((resolve) => { started = resolve; });
    void searchLore('v53', {
      ...generatedCatalogSearchAssets,
      loadManifest() {
        started();
        return new Promise(() => {});
      },
    });
    await loading;

    await expect(searchLore('v53', generatedCatalogSearchAssets)).resolves.toMatchObject({
      status: 'success', provider: 'orama',
    });
  });

  it('keeps the two indexes searched last, whichever versions were searched before', async () => {
    const { assets, reads } = countedAssets();
    for (const version of REGISTERED_VERSION_KEYS) await searchLore(version, assets);
    const [older, previous, newest] = REGISTERED_VERSION_KEYS.slice(-3);
    reads.length = 0;

    for (const version of [previous!, newest!]) await searchLore(version, assets);
    expect(reads).toEqual([]);

    await searchLore(older!, assets);
    expect(reads).toEqual([older]);
    // The least recently searched index made room for it.
    await searchLore(newest!, assets);
    await searchLore(previous!, assets);
    expect(reads).toEqual([older, previous]);
  });
});
