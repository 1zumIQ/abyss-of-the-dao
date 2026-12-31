import { trustedCardOwnerEntries, type TrustedPackageV2 } from '@daoyuan/domain/resolution/contracts';
import { resolvePrePublicationCandidate } from '@daoyuan/domain/resolution';
import { cardBundles } from '@daoyuan/content/workshop-identity';
import { describe, expect, it, vi } from 'vitest';

import {
  loadPublishedCardCoreSnapshot,
  type PublishedCardCoreSnapshot,
} from '@daoyuan/card-data/manifests';
import { CARD_MANIFEST_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';

import {
  createPublishedTrustedCardManifestLoader,
  listTrustedCatalogPackages,
  parseTrustedCatalogPackage,
} from './published-catalog';

describe('published trusted CardManifest loader', () => {
  it('loads nothing until first use and retries after a rejected load', async () => {
    const coreVersion = CARD_MANIFEST_CORE_VERSIONS[0];
    const snapshot = await loadPublishedCardCoreSnapshot(coreVersion);
    const importFailure = new Error('transient CardManifest import failure');
    const loadSnapshot = vi.fn<(
      coreVersion: string,
    ) => Promise<PublishedCardCoreSnapshot>>()
      .mockRejectedValueOnce(importFailure)
      .mockResolvedValue(snapshot);
    const loadCardManifests = createPublishedTrustedCardManifestLoader({
      coreVersions: [coreVersion],
      loadSnapshot,
    });

    expect(loadSnapshot).not.toHaveBeenCalled();
    await expect(loadCardManifests()).rejects.toBe(importFailure);

    const recovered = await loadCardManifests();
    expect(recovered).toEqual([
      expect.objectContaining({
        coreVersion,
        cardManifestHash: snapshot.cardManifestHash,
      }),
    ]);
    await expect(loadCardManifests()).resolves.toBe(recovered);
    expect(loadSnapshot).toHaveBeenCalledTimes(2);
  });

  it('answers a caller while an earlier load never settles', async () => {
    const coreVersion = CARD_MANIFEST_CORE_VERSIONS[0];
    const snapshot = await loadPublishedCardCoreSnapshot(coreVersion);
    const loadSnapshot = vi.fn(async () => snapshot).mockReturnValueOnce(new Promise(() => {}));
    const loadCardManifests = createPublishedTrustedCardManifestLoader({ coreVersions: [coreVersion], loadSnapshot });

    void loadCardManifests();
    await expect(loadCardManifests()).resolves.toMatchObject([{ coreVersion }]);
  });
});

describe('published trusted card as a single core', () => {
  it('excludes bundled physical entries from core replacement targets but keeps the controller', async () => {
    const [card] = await createPublishedTrustedCardManifestLoader({
      coreVersions: ['5.7.0'],
      loadSnapshot: loadPublishedCardCoreSnapshot,
    })();
    const entries = trustedCardOwnerEntries(card!, 'daoyuan.core').map(entry => entry.entryId);
    expect(entries).toContain('daoyuan.worldbook.内容控制开关_玄天界_二选一');
    for (const { packageId, memberEntryIds } of cardBundles(card!.coreVersion)) {
      const owned = trustedCardOwnerEntries(card!, packageId).map(entry => entry.entryId);
      expect(new Set(owned)).toEqual(new Set(memberEntryIds));
      expect(owned.some(id => entries.includes(id))).toBe(false);
    }
  });

  it('resolves a transitive path through the pinned card without a package release', async () => {
    const cardManifests = await createPublishedTrustedCardManifestLoader({
      coreVersions: ['5.6.0', '5.7.0'],
      loadSnapshot: loadPublishedCardCoreSnapshot,
    })();
    const { packageId } = cardBundles('5.7.0')[0]!;
    const candidate = {
      id: 'dlc:daoyuan.adapter', type: 'dlc' as const, version: '1.0.0',
      dependencies: { [packageId]: '*' }, conflicts: {}, entries: [],
    };
    const catalog = { cardManifests: [...cardManifests], packages: [] };
    const result = resolvePrePublicationCandidate(candidate, catalog);
    expect(result.compatibleCoreVersions).toEqual(['5.7.0']);
    expect(result.attempts[1]).toMatchObject({
      loadOrder: [{ id: 'daoyuan.core' }, { id: packageId }, { id: candidate.id }],
    });
    expect(() => resolvePrePublicationCandidate({ ...candidate, id: packageId, dependencies: { 'daoyuan.core': '*' } }, catalog))
      .toThrow('cannot claim a built-in ID');
    expect(() => trustedCardOwnerEntries({ ...cardManifests[1]!, cardManifestHash: cardManifests[0]!.cardManifestHash }, packageId))
      .toThrow();
  });

  it('projects every source-backed built-in entry into the required core', async () => {
    const coreVersion = '5.6.0';
    const snapshot = await loadPublishedCardCoreSnapshot(coreVersion);
    const [card] = await createPublishedTrustedCardManifestLoader({
      coreVersions: [coreVersion],
      loadSnapshot: loadPublishedCardCoreSnapshot,
    })();

    expect(card).toMatchObject({ coreVersion, cardManifestHash: snapshot.cardManifestHash });
    expect(card?.components).toEqual([expect.objectContaining({
      id: 'daoyuan.core',
      required: true,
      dependencies: {},
      conflicts: {},
    })]);
    expect(card?.components[0]?.entries.map(({ entryId }) => entryId))
      .toEqual(snapshot.card.entries.map(({ entryId }) => entryId));
    // Build-generated Workshop Regex are gone; the official DLC patches the pool in place.
    const generated = new Set<string>(WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.map(({ generatedEntryId }) => generatedEntryId));
    expect(card?.components[0]?.entries.filter(({ entryId }) => generated.has(entryId))).toEqual([]);
    expect(card?.components[0]?.entries.map(({ entryId }) => entryId)).toEqual(
      expect.arrayContaining(WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.map(({ sourceEntryId }) => sourceEntryId)),
    );
  });
});

describe('trusted catalog package list', () => {
  function packageFixture(slug: string, versions: readonly string[]): TrustedPackageV2 {
    return {
      availability: 'available',
      id: `mod:pub_v1_${'a'.repeat(32)}.${slug}`,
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
  const list = (packages: readonly TrustedPackageV2[]) => (
    listTrustedCatalogPackages(packages.map(parseTrustedCatalogPackage))
  );

  it('orders packages and releases alike for every database row order', () => {
    const packages = [packageFixture('zeta', ['2.0.0', '1.10.0', '1.9.0']), packageFixture('alpha', ['1.1.0', '1.0.0'])];
    const reversed = [...packages].reverse().map((workshopPackage) => ({
      ...workshopPackage,
      releases: [...workshopPackage.releases].reverse(),
    }));

    expect(list(packages)).toEqual(list(reversed));
    expect(list(packages).map(({ id, releases }) => [id, releases.map(({ version }) => version)])).toEqual([
      [packages[1]!.id, ['1.0.0', '1.1.0']],
      [packages[0]!.id, ['1.9.0', '1.10.0', '2.0.0']],
    ]);
  });

  it('rejects a package listed twice', () => {
    const workshopPackage = packageFixture('duplicate', ['1.0.0']);

    expect(() => list([workshopPackage, workshopPackage])).toThrow(expect.objectContaining({
      issues: expect.arrayContaining([expect.objectContaining({ path: ['packages'] })]),
    }));
  });
});
