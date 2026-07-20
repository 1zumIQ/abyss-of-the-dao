/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest';
import { ACTIVE_APPLAUSE_CHARACTERS } from '@daoyuan/catalog/applause/domain';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/catalog/versioning';
import type { WeeklySortableCharacter } from '@daoyuan/catalog/character/domain';
import { resolveFeaturedTopByVersion } from './featured-top';

const candidateIds = ACTIVE_APPLAUSE_CHARACTERS.slice(0, 8).map(({ characterId }) => characterId);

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
  it('selects each version’s previous-week Top N with the shared tie-break and seven-item cap', async () => {
    const currentCounts = new Map(candidates.map((character, index) => [character.id, index]));
    const previousCounts = new Map(candidates.map((character, index) => [character.id, 100 - index]));

    const result = await resolveFeaturedTopByVersion({
      currentWeekId: '2026-W28',
      previousWeekId: '2026-W27',
      currentCounts,
      previousCounts,
      publishedVersionKeys: PUBLISHED_VERSION_KEYS,
      loadDataset: loadDataset(),
    });

    for (const version of PUBLISHED_VERSION_KEYS) {
      expect(result[version]).toMatchObject({
        state: 'ready', source: 'previous', weekId: '2026-W27',
      });
      if (result[version].state !== 'ready') throw new Error('Expected ready featured top');
      expect(result[version].characters.map(({ characterId }) => characterId)).toEqual(candidateIds.slice(0, 7));
      expect(result[version].characters).toHaveLength(7);
    }
  });

  it('falls back to the current week only when every prior candidate count is zero', async () => {
    const currentCounts = new Map(candidates.map((character, index) => [character.id, index * 10]));
    const previousCounts = new Map(candidates.map((character) => [character.id, 0]));

    const result = await resolveFeaturedTopByVersion({
      currentWeekId: '2026-W28',
      previousWeekId: '2026-W27',
      currentCounts,
      previousCounts,
      publishedVersionKeys: PUBLISHED_VERSION_KEYS,
      loadDataset: loadDataset(),
    });

    expect(result.v52).toMatchObject({
      state: 'ready', source: 'current', weekId: '2026-W28',
    });
    if (result.v52.state !== 'ready') throw new Error('Expected current fallback');
    expect(result.v52.characters[0]).toEqual({
      characterId: candidateIds.at(-1),
      week: 70,
    });
  });

  it('chooses the previous or current source independently for each version roster', async () => {
    const currentCounts = new Map([
      [candidateIds[0], 10],
      [candidateIds[1], 20],
    ]);
    const previousCounts = new Map([
      [candidateIds[0], 0],
      [candidateIds[1], 5],
    ]);

    const result = await resolveFeaturedTopByVersion({
      currentWeekId: '2026-W28',
      previousWeekId: '2026-W27',
      currentCounts,
      previousCounts,
      publishedVersionKeys: PUBLISHED_VERSION_KEYS,
      loadDataset: async (version) => ({
        characters: version === 'v49' ? [candidates[0]] : [candidates[1]],
      }),
    });

    expect(result.v49).toMatchObject({
      state: 'ready', source: 'current', weekId: '2026-W28',
    });
    expect(result.v52).toMatchObject({
      state: 'ready', source: 'previous', weekId: '2026-W27',
    });
  });

  it('falls back to the current Top N when the optional historical read is unavailable', async () => {
    const currentCounts = new Map(candidates.map((character, index) => [character.id, index]));

    const result = await resolveFeaturedTopByVersion({
      currentWeekId: '2026-W28',
      previousWeekId: '2026-W27',
      currentCounts,
      publishedVersionKeys: PUBLISHED_VERSION_KEYS,
      loadDataset: loadDataset(),
    });

    for (const version of PUBLISHED_VERSION_KEYS) {
      expect(result[version]).toMatchObject({
        state: 'ready', source: 'current', weekId: '2026-W28',
      });
    }
  });

  it('isolates malformed metadata to its version instead of hiding other versions’ historical Top N', async () => {
    const currentCounts = new Map(candidates.map((character, index) => [character.id, index]));
    const previousCounts = new Map(candidates.map((character, index) => [character.id, index + 1]));

    const result = await resolveFeaturedTopByVersion({
      currentWeekId: '2026-W28',
      previousWeekId: '2026-W27',
      currentCounts,
      previousCounts,
      publishedVersionKeys: PUBLISHED_VERSION_KEYS,
      loadDataset: loadDataset('v49'),
    });

    expect(result.v49).toEqual({ state: 'unavailable' });
    expect(result.v52).toMatchObject({ state: 'ready', source: 'previous' });
  });
});
