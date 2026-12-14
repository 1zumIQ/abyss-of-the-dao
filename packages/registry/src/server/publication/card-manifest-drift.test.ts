import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

import {
  loadPublishedCardManifest,
} from '@daoyuan/card-data/manifests';
import { describe, expect, it } from 'vitest';

import {
  decodeRegistryIndexWire,
  encodeRegistryIndexWire,
  type RegistryIndex,
} from '@daoyuan/domain/registry/snapshot';

import {
  RegistryCardManifestDriftError,
  recomputeRegistryCardManifestDriftV1,
} from './card-manifest-drift';
import { runPromise } from '@daoyuan/effect-kit/run';

const PACKAGE_RECORD_ID = '018f2000-0000-7000-8000-000000000002';
const PUBLISHER_ID = `pub_v1_${'a'.repeat(32)}`;

function registryIndex(
  manifests: RegistryIndex['cardManifests'],
  dependencyRange = '>=5.1.0 <6.0.0',
): RegistryIndex {
  return decodeRegistryIndexWire({
    schemaVersion: 3,
    openingDirectory: {pathname: `workshop-static/registry/v1/opening-directories/${'a'.repeat(64)}.json`, sha256: 'a'.repeat(64), byteLength: 65},
    cardManifests: manifests,
    packages: [{
      packageId: `mod:${PUBLISHER_ID}.drift_fixture`,
      type: 'mod',
      availability: 'available',
      publisher: {
        publisherId: PUBLISHER_ID,
        currentDisplayName: 'Drift fixture',
        currentAvatarUrl: null,
      },
      releases: [{
        version: '1.0.0',
        availability: 'available',
        displayName: 'Drift fixture',
        summary: 'A deterministic CardManifest drift fixture',
        tags: ['story'],
        publishedAt: '2026-07-20T00:00:00.000Z',
        counts: {
          openingPresets: 0,
          dependencies: 1,
          conflicts: 0,
          worldbookEntries: 1,
          characterEntries: 0,
          regexEntries: 0,
          styles: 0,
          assets: 0,
        },
        dependencies: { 'daoyuan.core': dependencyRange },
        conflicts: {},
        releaseDocument: {
          pathname: `packages/${PACKAGE_RECORD_ID}/releases/1.0.0/release-document.json`,
          sha256: 'a'.repeat(64),
          byteLength: 1_024,
          mediaType: 'application/json',
        },
        artifact: {
          sha256: 'b'.repeat(64),
          byteLength: 2_048,
          mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
        },
        thumbnail: null,
      }],
    }],
  });
}

describe('Registry CardManifest drift recomputation', () => {
  it('does not require a core installation path for data-only released presets', async () => {
    const manifest = await loadPublishedCardManifest('5.2.0');
    const index = registryIndex([manifest]);
    const pkg = index.packages[0];
    if (pkg.availability !== 'available') throw new Error('Expected available package');
    const pure: RegistryIndex = {...index, packages: [{...pkg, releases: pkg.releases.map(release => ({...release, dependencies: {}, counts: {...release.counts, dependencies: 0, worldbookEntries: 0, openingPresets: 1}}))}]};
    await expect(runPromise(recomputeRegistryCardManifestDriftV1([manifest], pure))).resolves.toMatchObject({packageCount: 0, releaseCount: 0});
  });

  it('re-proves a compatible nonempty Registry with the publication resolver', async () => {
    const [v51, v52] = await Promise.all([
      loadPublishedCardManifest('5.1.0'),
      loadPublishedCardManifest('5.2.0'),
    ]);

    await expect(runPromise(recomputeRegistryCardManifestDriftV1(
      [v52, v51],
      registryIndex([v51]),
    ))).resolves.toEqual({
      coreVersionCount: 2,
      packageCount: 1,
      releaseCount: 1,
    });
  });

  it('fails closed when no target core can satisfy an immutable release', async () => {
    const [v51, v52] = await Promise.all([
      loadPublishedCardManifest('5.1.0'),
      loadPublishedCardManifest('5.2.0'),
    ]);

    await expect(runPromise(recomputeRegistryCardManifestDriftV1(
      [v52],
      registryIndex([v51], '>=5.1.0 <5.2.0'),
    ))).rejects.toMatchObject({
      code: 'REGISTRY_CARD_MANIFEST_DRIFT_INCOMPATIBLE',
      reason: 'release_incompatible',
    });
  });

  it('projects withdrawn history as structurally selectable for restoration safety', async () => {
    const v52 = await loadPublishedCardManifest('5.2.0');
    const available = registryIndex([v52]);
    const currentPackage = available.packages[0];
    if (currentPackage?.availability !== 'available') {
      throw new TypeError('Expected available package fixture');
    }
    const withdrawn = decodeRegistryIndexWire(encodeRegistryIndexWire({
      ...available,
      packages: [{
        packageId: currentPackage.packageId,
        availability: 'withdrawn' as const,
        releases: currentPackage.releases.map((release) => ({
          version: release.version,
          artifact: { sha256: release.artifact.sha256 },
          dependencies: release.dependencies,
          conflicts: release.conflicts,
        })),
      }],
    }));

    await expect(runPromise(recomputeRegistryCardManifestDriftV1(
      [v52],
      withdrawn,
    ))).resolves.toMatchObject({
      packageCount: 1,
      releaseCount: 1,
    });
  });

  it('wraps malformed target catalogs as an observable recomputation failure', async () => {
    const v52 = await loadPublishedCardManifest('5.2.0');
    const malformed = {
      ...v52,
      components: [],
    };

    try {
      await runPromise(recomputeRegistryCardManifestDriftV1(
        [malformed] as never,
        registryIndex([v52]),
      ));
      throw new TypeError('Expected drift recomputation to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(RegistryCardManifestDriftError);
      expect(error).toMatchObject({
        code: 'REGISTRY_CARD_MANIFEST_DRIFT_RECOMPUTATION_FAILED',
        reason: 'catalog_invalid',
      });
    }
  });
});
