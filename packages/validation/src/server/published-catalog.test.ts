import { cardCoreEntries } from '@daoyuan/domain/card-manifest';
import { describe, expect, it } from 'vitest';

import { loadPublishedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { CARD_MANIFEST_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';

import type { TrustedPackageV2 } from '@daoyuan/domain/resolution/contracts';

import { createPublishedWorkshopValidationCatalogPort } from './published-catalog';

const publisherId = `pub_v1_${'a'.repeat(32)}`;

function packageFixture(
  slug: string,
  versions: readonly string[],
): TrustedPackageV2 {
  return {
    availability: 'available',
    id: `mod:${publisherId}.${slug}`,
    type: 'mod',
    releases: versions.map((version) => ({
      contentVersion: 1,
      availability: 'available',
      version,
      artifactSha256: 'b'.repeat(64),
      blobIds: [],
      dependencies: { 'daoyuan.core': '>=4.9.0 <6.0.0' },
      conflicts: {},
      entries: [],
    })),
  };
}

describe('published Workshop validation catalog', () => {
  it('projects every reviewed CardManifest as a single core', async () => {
    const catalog = await createPublishedWorkshopValidationCatalogPort(async () => [])
      .readCurrent(undefined);
    const reviewedSnapshots = await Promise.all(
      CARD_MANIFEST_CORE_VERSIONS.map(loadPublishedCardCoreSnapshot),
    );

    expect(catalog.envelope.data.cardManifests.map(({ coreVersion }) => coreVersion))
      .toEqual(CARD_MANIFEST_CORE_VERSIONS);
    expect(reviewedSnapshots.length).toBeGreaterThan(0);
    for (const [index, manifest] of catalog.envelope.data.cardManifests.entries()) {
      const reviewed = reviewedSnapshots[index]!;
      expect(reviewed.card.entries.length).toBeGreaterThan(0);
      expect(manifest.cardManifestHash).toBe(reviewed.cardManifestHash);
      // The hash covers the distribution, but only core-owned targets enter its catalog.
      expect(Object.fromEntries(manifest.components.map(({ id, entries }) => [
        id,
        entries.map(({ entryId }) => entryId).sort(),
      ]))).toEqual({ 'daoyuan.core': cardCoreEntries(reviewed.card).map(({ entryId }) => entryId).sort() });
    }
  });

  it('canonicalizes database package and release ordering before hashing', async () => {
    const packages = [
      packageFixture('zeta', ['2.0.0', '1.0.0']),
      packageFixture('alpha', ['1.1.0', '1.0.0']),
    ];
    const reversed = [...packages].reverse().map((workshopPackage) => ({
      ...workshopPackage,
      releases: [...workshopPackage.releases].reverse(),
    }));

    const left = await createPublishedWorkshopValidationCatalogPort(
      async () => packages,
    ).readCurrent(undefined);
    const right = await createPublishedWorkshopValidationCatalogPort(
      async () => reversed,
    ).readCurrent(undefined);

    expect(left.catalogHash).toBe(right.catalogHash);
    expect(left.envelope.data.packages.map(({ id }) => id)).toEqual([
      `mod:${publisherId}.alpha`,
      `mod:${publisherId}.zeta`,
    ]);
    expect(left.envelope.data.packages[1]?.releases.map(({ version }) => version))
      .toEqual(['1.0.0', '2.0.0']);
  });
});
