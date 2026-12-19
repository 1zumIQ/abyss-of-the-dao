import { describe, expect, it, vi } from 'vitest';

import {
  loadPublishedCardCoreSnapshot,
  type PublishedCardCoreSnapshot,
} from '@daoyuan/card-data/manifests';
import { CARD_MANIFEST_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';

import {
  createPublishedTrustedCardManifestLoader,
  createPublishedWorkshopTrustedCatalogLoader,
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

describe('published trusted card as a single core', () => {
  it('excludes bundled physical entries from core replacement targets but keeps the controller', async () => {
    const [card] = await createPublishedTrustedCardManifestLoader({
      coreVersions: ['5.7.0'],
      loadSnapshot: loadPublishedCardCoreSnapshot,
    })();
    const entries = card!.components[0]!.entries.map(entry => entry.entryId);
    expect(entries).toContain('daoyuan.worldbook.内容控制开关_玄天界_二选一');
    expect(entries).not.toContain('daoyuan.character.桃幽');
    expect(entries).not.toContain('daoyuan.worldbook.详细人物_星宿');
    expect(entries).not.toContain('daoyuan.worldbook.势力详情_黑金阁');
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
