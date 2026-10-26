/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest';
import { ACTIVE_APPLAUSE_CHARACTERS } from '@daoyuan/content/character/registry';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/content/versioning';
import type { WeeklySortableCharacter } from '@daoyuan/content/character/domain';
import { resolveGalleryFeaturedTop } from './featured-top';

const candidateIds = ACTIVE_APPLAUSE_CHARACTERS.slice(0, 12).map(({ characterId }) => characterId);

const candidates = candidateIds.map((id, index) => ({
  id,
  name: `测试人物${index + 1}`,
  realmTier: index % 2 === 0 ? '金丹期' : '筑基期',
})) satisfies WeeklySortableCharacter[];

const input = {
  version: 'v52',
  now: () => new Date('2026-07-10T12:00:00.000Z'),
  publishedVersionKeys: PUBLISHED_VERSION_KEYS,
  loadDataset: async () => ({ characters: candidates }),
};

describe('gallery featured Top N resolver', () => {
  it('loads only the selected dataset and caps its previous-week Top N at ten', async () => {
    const loadedVersions: string[] = [];
    const repository = {
      readWeeklyRankings: async (_ids: readonly number[], weekId: string) => (
        weekId === '2026-W27'
          ? new Map(candidates.map(({ id }, index) => [id, 100 - index]))
          : new Map<number, number>()
      ),
    };

    const result = await resolveGalleryFeaturedTop({
      ...input,
      repository,
      loadDataset: async (version) => {
        loadedVersions.push(version);
        if (version !== input.version) throw new Error('Unrelated dataset must not be read');
        return { characters: candidates };
      },
    });

    expect(result).toEqual({
      state: 'ready',
      source: 'previous',
      weekId: '2026-W27',
      characters: candidateIds.slice(0, 10).map((characterId, index) => ({ characterId, week: 100 - index })),
    });
    expect(loadedVersions).toEqual([input.version]);
  });

  it('uses the shared realm, name and identity tie ordering', async () => {
    const tied = [
      { ...candidates[3], name: 'Alpha', realmTier: '筑基期' },
      { ...candidates[0], name: 'Alpha', realmTier: '金丹期' },
      { ...candidates[1], name: 'Zulu', realmTier: '筑基期' },
      { ...candidates[2], name: 'Alpha', realmTier: '筑基期' },
    ] satisfies WeeklySortableCharacter[];
    const result = await resolveGalleryFeaturedTop({
      ...input,
      repository: { readWeeklyRankings: async () => new Map(tied.map(({ id }) => [id, 5])) },
      loadDataset: async () => ({ characters: tied }),
    });

    expect(result).toMatchObject({
      state: 'ready',
      characters: [candidateIds[2], candidateIds[3], candidateIds[1], candidateIds[0]]
        .map((characterId) => ({ characterId, week: 5 })),
    });
  });

  it('keeps a sparse previous week to active characters with positive counts', async () => {
    const result = await resolveGalleryFeaturedTop({
      ...input,
      repository: { readWeeklyRankings: async () => new Map([[candidateIds[0], 5], [candidateIds[1], 0], [-1, 100]]) },
      loadDataset: async () => ({ characters: [...candidates, { ...candidates[0], id: -1 }] }),
    });

    expect(result).toMatchObject({ state: 'ready', characters: [{ characterId: candidateIds[0], week: 5 }] });
  });

  it.each([
    new Map(candidates.map(({ id }) => [id, 0])),
    new Map<number, number>(),
  ])('keeps an empty previous week unavailable without a current-week fallback (%#)', async (counts) => {
    const result = await resolveGalleryFeaturedTop({
      ...input,
      repository: { readWeeklyRankings: async () => counts },
    });

    expect(result).toEqual({ state: 'unavailable' });
  });

  it('keeps an unpublished version unavailable', async () => {
    const result = await resolveGalleryFeaturedTop({
      ...input,
      version: 'unpublished',
      repository: { readWeeklyRankings: async () => new Map([[candidateIds[0], 5]]) },
    });

    expect(result).toEqual({ state: 'unavailable' });
  });

  it.each(['repository', 'dataset'])('maps %s failure to unavailable without throwing', async (failure) => {
    const result = await resolveGalleryFeaturedTop({
      ...input,
      repository: { readWeeklyRankings: async () => {
        if (failure === 'repository') throw new Error('Redis unavailable');
        return new Map([[candidateIds[0], 5]]);
      } },
      loadDataset: async () => {
        if (failure === 'dataset') throw new Error('Invalid version index');
        return { characters: candidates };
      },
    });

    expect(result).toEqual({ state: 'unavailable' });
  });
});
