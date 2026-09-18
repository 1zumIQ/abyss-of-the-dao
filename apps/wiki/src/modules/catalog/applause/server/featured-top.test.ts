/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest';
import { ACTIVE_APPLAUSE_CHARACTERS } from '@daoyuan/catalog/applause/domain';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/catalog/versioning';
import type { WeeklySortableCharacter } from '@daoyuan/catalog/character/domain';
import {
  resolveFeaturedTopByVersion,
  resolveGalleryFeaturedTop,
} from './featured-top';

const candidateIds = ACTIVE_APPLAUSE_CHARACTERS.slice(0, 12).map(({ characterId }) => characterId);

const candidates = candidateIds.map((id, index) => ({
  id,
  name: `测试人物${index + 1}`,
  realmTier: index % 2 === 0 ? '金丹期' : '筑基期',
})) satisfies WeeklySortableCharacter[];

function loadDataset(versionToFail?: string) {
  return async (version: string) => {
    if (version === versionToFail) throw new Error('invalid version index');
    return { characters: candidates };
  };
}

describe('weekly featured Top N resolver', () => {
  it('selects each version’s previous-week Top N with the shared tie-break and ten-item cap', async () => {
    const previousCounts = new Map(candidates.map((character, index) => [character.id, 100 - index]));

    const result = await resolveFeaturedTopByVersion({
      previousWeekId: '2026-W27',
      previousCounts,
      publishedVersionKeys: PUBLISHED_VERSION_KEYS,
      loadDataset: loadDataset(),
    });

    for (const version of PUBLISHED_VERSION_KEYS) {
      expect(result[version]).toMatchObject({
        state: 'ready', source: 'previous', weekId: '2026-W27',
      });
      if (result[version].state !== 'ready') throw new Error('Expected ready featured top');
      expect(result[version].characters.map(({ characterId }) => characterId)).toEqual(candidateIds.slice(0, 10));
      expect(result[version].characters).toHaveLength(10);
    }
  });

  it('keeps a sparse previous week to the characters it applauded', async () => {
    const applaudedIds = new Set(candidateIds.slice(0, 3));
    const previousCounts = new Map(candidates.map(({ id }, index) => [
      id,
      applaudedIds.has(id) ? 5 - index : 0,
    ]));

    const result = await resolveFeaturedTopByVersion({
      previousWeekId: '2026-W27',
      previousCounts,
      publishedVersionKeys: PUBLISHED_VERSION_KEYS,
      loadDataset: loadDataset(),
    });

    for (const version of PUBLISHED_VERSION_KEYS) {
      const featured = result[version];
      if (featured.state !== 'ready') throw new Error('Expected ready featured top');
      expect(featured.characters.map(({ characterId }) => characterId)).toEqual(candidateIds.slice(0, 3));
      expect(featured.characters.every(({ week }) => week > 0)).toBe(true);
    }
  });

  it('makes the featured row unavailable when every prior candidate count is zero', async () => {
    const previousCounts = new Map(candidates.map((character) => [character.id, 0]));

    const result = await resolveFeaturedTopByVersion({
      previousWeekId: '2026-W27',
      previousCounts,
      publishedVersionKeys: PUBLISHED_VERSION_KEYS,
      loadDataset: loadDataset(),
    });

    expect(result.v52).toEqual({ state: 'unavailable' });
  });

  it('makes the featured row unavailable when previous counts are missing', async () => {
    const result = await resolveFeaturedTopByVersion({
      previousWeekId: '2026-W27',
      previousCounts: new Map(),
      publishedVersionKeys: PUBLISHED_VERSION_KEYS,
      loadDataset: loadDataset(),
    });

    for (const version of PUBLISHED_VERSION_KEYS) {
      expect(result[version]).toEqual({ state: 'unavailable' });
    }
  });

  it('isolates malformed metadata to its version instead of hiding other versions’ historical Top N', async () => {
    const previousCounts = new Map(candidates.map((character, index) => [character.id, index + 1]));

    const result = await resolveFeaturedTopByVersion({
      previousWeekId: '2026-W27',
      previousCounts,
      publishedVersionKeys: PUBLISHED_VERSION_KEYS,
      loadDataset: loadDataset('v49'),
    });

    expect(result.v49).toEqual({ state: 'unavailable' });
    expect(result.v52).toMatchObject({ state: 'ready', source: 'previous' });
  });
});

describe('gallery featured Top N resolver', () => {
  it('resolves the previous-week Top N for one version from the repository', async () => {
    const repository = {
      readWeeklyRankings: async () => new Map(candidates.map((character, index) => [
        character.id,
        100 - index,
      ])),
    };

    const result = await resolveGalleryFeaturedTop({
      version: 'v52',
      now: () => new Date('2026-08-07T12:00:00.000Z'),
      repository,
      publishedVersionKeys: PUBLISHED_VERSION_KEYS,
      loadDataset: loadDataset(),
    });

    expect(result).toMatchObject({
      state: 'ready',
      source: 'previous',
    });
  });

  it('maps any repository failure to unavailable without throwing', async () => {
    const repository = {
      readWeeklyRankings: async () => {
        throw new Error('redis unavailable');
      },
    };

    const result = await resolveGalleryFeaturedTop({
      version: 'v52',
      repository,
      publishedVersionKeys: PUBLISHED_VERSION_KEYS,
      loadDataset: loadDataset(),
    });

    expect(result).toEqual({ state: 'unavailable' });
  });
});
