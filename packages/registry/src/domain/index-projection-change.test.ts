import { describe, expect, it } from 'vitest';

import type { RegistryAvailablePackageV6, RegistryIndex, RegistryPackageV6 } from '@daoyuan/domain/registry/snapshot';

import { diffRegistryIndexProjections, unchangedRegistryIndexProjections } from './index-projection-change';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const recordId = (position: number) => `018f0000-0000-7000-8000-00000000000${position}`;
const modId = (position: number) => `mod:${publisherId}.package_${position}`;

function release(position: number, version: string, openingPresets = 0) {
  return {
    version,
    availability: 'available' as const,
    displayName: `Package ${position}`,
    summary: 'A projection change fixture',
    tags: [],
    publishedAt: '2026-12-01T00:00:00.000Z',
    contentVersion: 1,
    counts: { openingPresets, dependencies: 0, conflicts: 0, worldbookEntries: 1, characterEntries: 0, regexEntries: 0, scriptEntries: 0, styles: 0, assets: 0 },
    dependencies: {},
    conflicts: {},
    thumbnail: null,
    releaseDocument: {
      pathname: `packages/${recordId(position)}/releases/${version}/release-document.json`,
      sha256: `${position}`.repeat(64),
      byteLength: 1_024,
      mediaType: 'application/json',
    },
    artifact: { sha256: 'f'.repeat(64), byteLength: 2_048, mediaType: 'application/vnd.daoyuan.dymod+zip' },
  };
}

function modPackage(position: number, options: Readonly<{ openingPresets?: number; displayName?: string }> = {}) {
  return {
    packageId: modId(position),
    type: 'mod',
    availability: 'available',
    publisher: { publisherId, currentDisplayName: options.displayName ?? 'Publisher', currentAvatarUrl: null },
    releases: [release(position, '1.1.0', options.openingPresets), release(position, '1.0.0', options.openingPresets)],
  } as unknown as RegistryAvailablePackageV6;
}

function indexOf(packages: readonly RegistryPackageV6[]): RegistryIndex {
  return { schemaVersion: 7, cardManifests: [], openingDirectory: null, packages: [...packages] } as unknown as RegistryIndex;
}

const base = () => [modPackage(1), modPackage(2, { openingPresets: 2 }), modPackage(3)];

/** `packages` with the one at `position` replaced, every other object kept. */
function replacing(packages: readonly RegistryPackageV6[], position: number, next: RegistryPackageV6) {
  return packages.map((pkg, candidate) => (candidate === position ? next : pkg));
}

function yank(pkg: RegistryAvailablePackageV6, releasePosition: number): RegistryAvailablePackageV6 {
  return {
    ...pkg,
    releases: pkg.releases.map((candidate, position) => (
      position === releasePosition ? { ...candidate, availability: 'yanked' } : candidate
    )),
  } as RegistryAvailablePackageV6;
}

describe('Registry Index projection changes', () => {
  it('reports nothing for the same packages, whether shared or equal copies', () => {
    const packages = base();
    expect(diffRegistryIndexProjections(indexOf(packages), indexOf(packages))).toEqual(unchangedRegistryIndexProjections);
    expect(diffRegistryIndexProjections(indexOf(packages), indexOf(base()))).toEqual(unchangedRegistryIndexProjections);
  });

  it('keeps every projection but the package itself for a content update without openings', () => {
    const packages = base();
    const updated = { ...packages[0]!, releases: [release(1, '1.2.0'), ...(packages[0] as RegistryAvailablePackageV6).releases] } as RegistryPackageV6;

    expect(diffRegistryIndexProjections(indexOf(packages), indexOf(replacing(packages, 0, updated)))).toEqual({
      ...unchangedRegistryIndexProjections,
      packageIds: [modId(1)],
    });
  });

  it('changes the opening sources when a source release changes or leaves', () => {
    const packages = base();
    const source = packages[1] as RegistryAvailablePackageV6;
    const newer = { ...source, releases: [release(2, '1.2.0', 2), ...source.releases] } as RegistryPackageV6;
    const withoutOpenings = { ...source, releases: [release(2, '1.2.0', 0), ...source.releases] } as RegistryPackageV6;

    expect(diffRegistryIndexProjections(indexOf(packages), indexOf(replacing(packages, 1, newer))))
      .toMatchObject({ packageIds: [modId(2)], openingSources: true, visibility: false });
    expect(diffRegistryIndexProjections(indexOf(packages), indexOf(replacing(packages, 1, withoutOpenings))))
      .toMatchObject({ packageIds: [modId(2)], openingSources: true, visibility: false });
  });

  it('keeps the opening sources when only an older release of a source is yanked', () => {
    const packages = base();
    expect(diffRegistryIndexProjections(indexOf(packages), indexOf(replacing(packages, 1, yank(packages[1] as RegistryAvailablePackageV6, 1)))))
      .toEqual({ ...unchangedRegistryIndexProjections, packageIds: [modId(2)] });
  });

  it('changes visibility when a package gains, loses or stops showing a release', () => {
    const packages = base();
    const allYanked = yank(yank(packages[0] as RegistryAvailablePackageV6, 0), 1);
    const withdrawn = { packageId: modId(1), availability: 'withdrawn', releases: [] } as unknown as RegistryPackageV6;

    expect(diffRegistryIndexProjections(indexOf(packages), indexOf([...packages, modPackage(4)])))
      .toMatchObject({ packageIds: [modId(4)], visibility: true, openingSources: false, publisherIds: [] });
    expect(diffRegistryIndexProjections(indexOf(packages), indexOf(packages.slice(1))))
      .toMatchObject({ packageIds: [modId(1)], visibility: true });
    expect(diffRegistryIndexProjections(indexOf(packages), indexOf(replacing(packages, 0, allYanked))))
      .toMatchObject({ packageIds: [modId(1)], visibility: true, openingSources: false });
    expect(diffRegistryIndexProjections(indexOf(packages), indexOf(replacing(packages, 0, withdrawn))))
      .toMatchObject({ packageIds: [modId(1)], visibility: true, publisherIds: [] });
    // Yanking a source's only visible releases also removes its presets.
    expect(diffRegistryIndexProjections(indexOf(packages), indexOf(replacing(packages, 1, yank(yank(packages[1] as RegistryAvailablePackageV6, 0), 1)))))
      .toMatchObject({ openingSources: true, visibility: true });
  });

  it('names the publisher whose presentation converged across its packages', () => {
    const packages = base();
    const renamed = packages.map((pkg) => ({ ...pkg, publisher: { ...(pkg as RegistryAvailablePackageV6).publisher, currentDisplayName: 'Renamed' } }) as RegistryPackageV6);

    expect(diffRegistryIndexProjections(indexOf(packages), indexOf(renamed))).toEqual({
      ...unchangedRegistryIndexProjections,
      packageIds: [modId(1), modId(2), modId(3)],
      publisherIds: [publisherId],
    });
  });

  it('reports a card manifest change apart from packages', () => {
    const packages = base();
    const next = { ...indexOf(packages), cardManifests: [{ coreVersion: '5.2.0' }] } as unknown as RegistryIndex;
    expect(diffRegistryIndexProjections(indexOf(packages), next)).toEqual({ ...unchangedRegistryIndexProjections, cardManifests: true });
  });
});
