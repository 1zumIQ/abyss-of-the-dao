import { describe, expect, it, vi } from 'vitest';

import {
  CardManifestComponentViewUnavailableError,
  InvalidPublishedCardManifestError,
  UnsupportedCardCoreVersionError,
  createPublishedCardManifestLoader,
} from './loader';
import { loadPublishedCardManifest } from './published';
import {
  cardManifestEnvelopeSchemaV2,
  computeCardManifestHash,
  normalizeCardManifest,
} from '@daoyuan/domain/card-manifest';
import { V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE } from '@daoyuan/domain/card-manifest/testing/v52-partial-manifest';

const V52_PARTIAL_CORE = normalizeCardManifest(V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE);
// The same card published without components, as a core registered after
// the shipped v1 manifests publishes.
const V52_PARTIAL_V2_ENVELOPE = cardManifestEnvelopeSchemaV2.parse({
  schemaVersion: 2,
  data: V52_PARTIAL_CORE,
});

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
      cardManifestHash: await computeCardManifestHash(V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE),
      published: V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE,
      card: V52_PARTIAL_CORE,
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

  it('serves a v1 manifest as published and as the single core', async () => {
    const loader = createPublishedCardManifestLoader({
      '5.2.0': async () => V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE,
    });

    const core = await loader.loadCoreSnapshot('5.2.0');
    expect(core).toEqual({
      cardManifestHash: await computeCardManifestHash(V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE),
      published: V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE,
      card: V52_PARTIAL_CORE,
    });
    expect(loader.loadCoreSnapshot('5.2.0')).toBe(loader.loadCoreSnapshot('5.2.0'));
    expect(Object.isFrozen(core.card.entryGroups)).toBe(true);
    // Both views read the one decoded envelope and its hash.
    const reviewed = await loader.loadReviewedSnapshot('5.2.0');
    expect(reviewed.published).toBe(core.published);
    expect(reviewed.envelope).toBe(core.published);
    expect(reviewed.cardManifestHash).toBe(core.cardManifestHash);
  });

  it('serves a v2 manifest as published, hashing the v2 envelope, without a component view', async () => {
    const source = vi.fn(async () => V52_PARTIAL_V2_ENVELOPE);
    const loader = createPublishedCardManifestLoader({ '5.2.0': source });

    const core = await loader.loadCoreSnapshot('5.2.0');
    expect(core).toEqual({
      cardManifestHash: await computeCardManifestHash(V52_PARTIAL_V2_ENVELOPE),
      published: V52_PARTIAL_V2_ENVELOPE,
      card: V52_PARTIAL_V2_ENVELOPE.data,
    });
    expect(core.cardManifestHash).not.toBe(
      await computeCardManifestHash(V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE),
    );
    await expect(loader.loadReviewedSnapshot('5.2.0')).rejects.toBeInstanceOf(
      CardManifestComponentViewUnavailableError,
    );
    await expect(loader.load('5.2.0')).rejects.toBeInstanceOf(
      CardManifestComponentViewUnavailableError,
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
    await expect(futureLoader.loadCoreSnapshot('5.2.0')).rejects.toBeInstanceOf(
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

  it('publishes complete manifests without exposing the partial testing fixture', async () => {
    const publishedV52 = await loadPublishedCardManifest('5.2.0');

    expect(publishedV52.entries).not.toEqual(
      V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data.entries,
    );
  });
});
