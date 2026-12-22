import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

import {
  loadPublishedCardManifest,
} from '@daoyuan/card-data/manifests';
import { describe, expect, it } from 'vitest';

import {
  decodeRegistryIndexWire,
  encodeRegistryIndexWireAt,
  RegistryIndexSchemaVersion,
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

type AvailableFixturePackage = Extract<RegistryIndex['packages'][number], { availability: 'available' }>;

function availableFixturePackage(index: RegistryIndex): AvailableFixturePackage {
  const pkg = index.packages.find(({ packageId }) => packageId.startsWith('mod:'));
  if (pkg?.availability !== 'available') throw new TypeError('Expected the available fixture package');
  return pkg;
}

function withRelations(
  index: RegistryIndex,
  dependencies: Readonly<Record<string, string>>,
  conflicts: Readonly<Record<string, string>> = {},
): RegistryIndex {
  const pkg = availableFixturePackage(index);
  return decodeRegistryIndexWire(encodeRegistryIndexWireAt(RegistryIndexSchemaVersion, {
    ...index,
    packages: [{
      ...pkg,
      releases: pkg.releases.map((release) => ({
        ...release,
        counts: {
          ...release.counts,
          dependencies: Object.keys(dependencies).length,
          conflicts: Object.keys(conflicts).length,
        },
        dependencies: { ...dependencies },
        conflicts: { ...conflicts },
      })),
    }],
  }));
}

/** Adds an external package under the built-in injection ID, which no Registry may hold. */
function withCharacterPool(index: RegistryIndex, coreVersion: string): RegistryIndex {
  const pkg = availableFixturePackage(index);
  const [release] = pkg.releases;
  return decodeRegistryIndexWire(encodeRegistryIndexWireAt(RegistryIndexSchemaVersion, {
    ...index,
    packages: [{
      packageId: 'dlc:daoyuan.workshop_character_pool',
      type: 'dlc',
      availability: 'available',
      publisher: null,
      releases: [{
        ...release,
        version: coreVersion,
        displayName: 'Workshop character pool',
        counts: { ...release.counts, dependencies: 1, conflicts: 0, worldbookEntries: 0, regexEntries: 8 },
        dependencies: { 'daoyuan.core': coreVersion },
        conflicts: {},
        releaseDocument: {
          ...release.releaseDocument,
          pathname: `packages/018f2000-0000-7000-8000-000000000003/releases/${coreVersion}/release-document.json`,
        },
        artifact: { ...release.artifact, sha256: 'c'.repeat(64) },
      }],
    }, ...index.packages],
  }));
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
    const withdrawn = decodeRegistryIndexWire(encodeRegistryIndexWireAt(RegistryIndexSchemaVersion, {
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

  it('proves historical component dependencies against the single core', async () => {
    const v52 = await loadPublishedCardManifest('5.2.0');
    // A component dependency requires the core with its signed range, even
    // for a component that no card lists any more.
    for (const componentId of [v52.components.find(({ id }) => id !== 'daoyuan.core')!.id, 'daoyuan.retired_component']) {
      await expect(runPromise(recomputeRegistryCardManifestDriftV1(
        [v52],
        withRelations(registryIndex([v52]), { [componentId]: '^5.2.0' }),
      ))).resolves.toEqual({ coreVersionCount: 1, packageCount: 1, releaseCount: 1 });
      await expect(runPromise(recomputeRegistryCardManifestDriftV1(
        [v52],
        withRelations(registryIndex([v52]), { [componentId]: '^5.3.0' }),
      ))).rejects.toMatchObject({ reason: 'release_incompatible' });
    }
  });

  it('proves a character-injection dependency through the character-pool DLC', async () => {
    const v52 = await loadPublishedCardManifest('5.2.0');
    const dependent = withRelations(registryIndex([v52]), {
      'daoyuan.regex.workshop_character_injection': '^5.2.0',
    });

    await expect(runPromise(recomputeRegistryCardManifestDriftV1([v52], dependent)))
      .resolves.toEqual({ coreVersionCount: 1, packageCount: 1, releaseCount: 1 });
    await expect(runPromise(recomputeRegistryCardManifestDriftV1([v52], withCharacterPool(dependent, '5.2.0'))))
      .rejects.toMatchObject({ reason: 'solver_failed' });
  });

  it('skips a release that a card-component conflict makes ineligible on every card', async () => {
    const v52 = await loadPublishedCardManifest('5.2.0');
    const component = v52.components.find(({ id }) => id !== 'daoyuan.core')!.id;
    // Even a range no card version satisfies leaves the release ineligible
    // rather than incompatible with the proposed manifests.
    for (const conflicts of [{ [component]: '*' }, { 'daoyuan.retired_component': '<1.0.0' }]) {
      await expect(runPromise(recomputeRegistryCardManifestDriftV1(
        [v52],
        withRelations(registryIndex([v52]), { 'daoyuan.core': '^5.2.0' }, conflicts),
      ))).resolves.toEqual({ coreVersionCount: 1, packageCount: 1, releaseCount: 0 });
    }
    // A core conflict keeps its proof.
    const viaPool = { 'dlc:daoyuan.workshop_character_pool': '^5.2.0' };
    await expect(runPromise(recomputeRegistryCardManifestDriftV1(
      [v52],
      withRelations(registryIndex([v52]), viaPool),
    ))).resolves.toMatchObject({ releaseCount: 1 });
    await expect(runPromise(recomputeRegistryCardManifestDriftV1(
      [v52],
      withRelations(registryIndex([v52]), viaPool, { 'daoyuan.core': '^5.2.0' }),
    ))).rejects.toMatchObject({ reason: 'release_incompatible' });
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
