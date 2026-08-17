import { describe, expect, it, vi } from 'vitest';

import {
  InvalidPublishedCardManifestError,
  UnsupportedCardCoreVersionError,
  createPublishedCardManifestLoader,
} from './loader';
import {
  loadPublishedCardManifest,
  loadPublishedCardManifestExactNameIndex,
  publishedCardCoreVersions,
} from './published';
import { V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE } from './testing/v52-partial-manifest.fixture';
import { CARD_MANIFEST_CORE_VERSIONS } from './version-policy';

describe('published CardManifest loader', () => {
  it('loads only an exact, explicitly published core version', async () => {
    const source = vi.fn(async () => V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE);
    const loader = createPublishedCardManifestLoader({
      '5.2.0': source,
    });

    expect(loader.coreVersions).toEqual(['5.2.0']);
    expect(loader.has('5.2.0')).toBe(true);
    expect(loader.has('5.2')).toBe(false);
    const firstSnapshotPromise = loader.loadSnapshot('5.2.0');
    expect(loader.loadSnapshot('5.2.0')).toBe(firstSnapshotPromise);
    await expect(loader.load('5.2.0')).resolves.toEqual(
      V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data,
    );
    await expect(firstSnapshotPromise).resolves.toEqual({
      cardManifestHash: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
      manifest: V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data,
    });
    await expect(loader.load('5.2')).rejects.toBeInstanceOf(
      UnsupportedCardCoreVersionError,
    );
    await expect(loader.load('v52')).rejects.toBeInstanceOf(
      UnsupportedCardCoreVersionError,
    );
    await expect(loader.load('5.1.0')).rejects.toBeInstanceOf(
      UnsupportedCardCoreVersionError,
    );
    await expect(loader.loadSnapshot('5.2')).rejects.toBeInstanceOf(
      UnsupportedCardCoreVersionError,
    );
    expect(source).toHaveBeenCalledTimes(1);
  });

  it('fails closed when the source is future-versioned or declares another core', async () => {
    const futureLoader = createPublishedCardManifestLoader({
      '5.2.0': async () => ({
        ...V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE,
        schemaVersion: 3,
      }),
    });
    const mismatchedLoader = createPublishedCardManifestLoader({
      '5.1.0': async () => V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE,
    });

    await expect(futureLoader.load('5.2.0')).rejects.toBeInstanceOf(
      InvalidPublishedCardManifestError,
    );
    await expect(mismatchedLoader.load('5.1.0')).rejects.toBeInstanceOf(
      InvalidPublishedCardManifestError,
    );
  });

  it('validates package edges against the explicit frozen inventory', async () => {
    const externalManifest = {
      ...V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE,
      data: {
        ...V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data,
        components: V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data.components.map((component) => (
          component.id === 'daoyuan.聚宝乾坤'
            ? {
                ...component,
                dependencies: { 'dlc:daoyuan.bridge': '^1.0.0' },
              }
            : component
        )),
      },
    };
    const source = async () => externalManifest;
    const loaderWithoutInventory = createPublishedCardManifestLoader({
      '5.2.0': source,
    });
    const loaderWithInventory = createPublishedCardManifestLoader(
      { '5.2.0': source },
      {
        externalNodesByCoreVersion: {
          '5.2.0': [{
            id: 'dlc:daoyuan.bridge',
            dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
            conflicts: {},
          }],
        },
      },
    );

    await expect(loaderWithoutInventory.loadReviewedSnapshot('5.2.0'))
      .resolves.toMatchObject({
        envelope: externalManifest,
        manifest: externalManifest.data,
      });
    await expect(loaderWithoutInventory.load('5.2.0')).rejects.toBeInstanceOf(
      InvalidPublishedCardManifestError,
    );
    await expect(loaderWithInventory.load('5.2.0')).resolves.toEqual(
      externalManifest.data,
    );
  });

  it('rejects non-canonical registry keys before serving data', () => {
    expect(() => createPublishedCardManifestLoader({
      '5.2': async () => V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE,
    })).toThrow('Invalid published CardManifest registry key: 5.2');
  });

  it('snapshots the registry instead of observing later caller mutations', async () => {
    const originalSource = vi.fn(async () => V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE);
    const replacementSource = vi.fn(async () => ({
      ...V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE,
      schemaVersion: 3,
    }));
    const sources: Record<string, () => unknown | Promise<unknown>> = {
      '5.2.0': originalSource,
    };
    const loader = createPublishedCardManifestLoader(sources);

    sources['5.2.0'] = replacementSource;
    sources['5.1.0'] = originalSource;

    expect(loader.coreVersions).toEqual(['5.2.0']);
    expect(loader.has('5.1.0')).toBe(false);
    await expect(loader.load('5.2.0')).resolves.toEqual(
      V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data,
    );
    expect(originalSource).toHaveBeenCalledTimes(1);
    expect(replacementSource).not.toHaveBeenCalled();
  });

  it('caches one deeply immutable snapshot per core version', async () => {
    const loader = createPublishedCardManifestLoader({
      '5.2.0': async () => V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE,
    });

    const first = await loader.loadSnapshot('5.2.0');
    const second = await loader.loadSnapshot('5.2.0');

    expect(second).toBe(first);
    expect(await loader.load('5.2.0')).toBe(first.manifest);
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.manifest)).toBe(true);
    expect(Object.isFrozen(first.manifest.components)).toBe(true);
    expect(Object.isFrozen(first.manifest.components[1]!.dependencies)).toBe(true);
    const firstSourceEntry = first.manifest.entries.find(
      (entry) => entry.provenance === 'source-backed',
    );
    expect(firstSourceEntry).toBeDefined();
    expect(Object.isFrozen(firstSourceEntry!.sourceBinding)).toBe(true);
    expect(() => Object.defineProperty(first.manifest.components[0], 'description', {
      value: 'mutated',
    })).toThrow(TypeError);
  });

  it('publishes complete manifests without exposing the partial testing fixture', async () => {
    expect(publishedCardCoreVersions).toEqual(CARD_MANIFEST_CORE_VERSIONS);
    const publishedV52 = await loadPublishedCardManifest('5.2.0');

    expect(publishedV52.entries).toHaveLength(332);
    expect(publishedV52.entries).not.toEqual(
      V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data.entries,
    );
  });

  it('lazily builds one exact-name index over every published manifest', async () => {
    const first = loadPublishedCardManifestExactNameIndex();
    expect(loadPublishedCardManifestExactNameIndex()).toBe(first);

    const index = await first;
    expect(index.find('《道渊》v5.2')).toMatchObject({
      coreVersion: '5.2.0',
      kind: 'formal',
    });
    expect(index.find('道渊 版本：V 5.2.0')).toBeUndefined();
  });
});
