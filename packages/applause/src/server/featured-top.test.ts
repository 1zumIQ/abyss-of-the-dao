/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest';
import { ACTIVE_APPLAUSE_CHARACTERS } from '@daoyuan/content/character/registry';
import type { WeeklySortableCharacter } from '@daoyuan/content/character/domain';
import { APPLAUSE_SCHEMA_VERSION } from '@daoyuan/applause/protocol';
import type { ApplauseRankingSnapshots } from './ranking-snapshots';
import { resolveGalleryFeaturedTop } from './featured-top';

const candidateIds = ACTIVE_APPLAUSE_CHARACTERS.slice(0, 12).map(({ characterId }) => characterId);

const candidates = candidateIds.map((id, index) => ({
  id,
  name: `测试人物${index + 1}`,
  realmTier: index % 2 === 0 ? '金丹期' : '筑基期',
})) satisfies WeeklySortableCharacter[];

const NOW = new Date('2026-07-10T12:00:00.000Z');

function snapshots(loadCounts: (weekId: string) => ReadonlyMap<number, number>): Pick<ApplauseRankingSnapshots, 'readWeekly'> {
  return {
    async readWeekly(asOf, weekId = '') {
      return {
        schemaVersion: APPLAUSE_SCHEMA_VERSION,
        asOf: asOf.toISOString(),
        timezone: 'Asia/Shanghai',
        periods: { week: weekId },
        characters: Array.from(loadCounts(weekId), ([characterId, week]) => ({ characterId, week })),
      };
    },
  };
}

describe('gallery featured Top N resolver', () => {
  it('caps the previous-week Top N at ten among the selected characters', async () => {
    const result = await resolveGalleryFeaturedTop(candidates, snapshots((weekId) => weekId === '2026-W27'
      ? new Map(candidates.map(({ id }, index) => [id, 100 - index]))
      : new Map()), NOW);

    expect(result).toEqual({
      state: 'ready',
      source: 'previous',
      weekId: '2026-W27',
      characters: candidateIds.slice(0, 10).map((characterId, index) => ({ characterId, week: 100 - index })),
    });
  });

  it('uses the shared realm, name and identity tie ordering', async () => {
    const tied = [
      { ...candidates[3], name: 'Alpha', realmTier: '筑基期' },
      { ...candidates[0], name: 'Alpha', realmTier: '金丹期' },
      { ...candidates[1], name: 'Zulu', realmTier: '筑基期' },
      { ...candidates[2], name: 'Alpha', realmTier: '筑基期' },
    ] satisfies WeeklySortableCharacter[];
    const result = await resolveGalleryFeaturedTop(tied, snapshots(() => new Map(tied.map(({ id }) => [id, 5]))), NOW);

    expect(result).toMatchObject({
      state: 'ready',
      characters: [candidateIds[2], candidateIds[3], candidateIds[1], candidateIds[0]]
        .map((characterId) => ({ characterId, week: 5 })),
    });
  });

  it('keeps a sparse previous week to active characters with positive counts', async () => {
    const result = await resolveGalleryFeaturedTop(
      [...candidates, { ...candidates[0], id: -1 }],
      snapshots(() => new Map([[candidateIds[0], 5], [candidateIds[1], 0], [-1, 100]])),
      NOW,
    );

    expect(result).toMatchObject({ state: 'ready', characters: [{ characterId: candidateIds[0], week: 5 }] });
  });

  it.each([
    new Map(candidates.map(({ id }) => [id, 0])),
    new Map<number, number>(),
  ])('keeps an empty previous week unavailable without a current-week fallback (%#)', async (counts) => {
    const result = await resolveGalleryFeaturedTop(candidates, snapshots(() => counts), NOW);

    expect(result).toEqual({ state: 'unavailable' });
  });
});
