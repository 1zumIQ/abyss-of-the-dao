import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { projectDatasetGalleryCharacter } from '@daoyuan/data/artifacts';
import { generatedCatalogSource } from '@daoyuan/data/testing/generated-catalog';
import type { ApplauseRankingsBoardData } from '@/features/rankings/rankings-presentation';

import { createBoardPresentation } from './rankings-board-presentation';

const PERIOD_IDS = ['2026-W31', '2026-W32'] as const;

const scenario = fc.record({
  period: fc.constantFrom('weekly', 'yearly') as fc.Arbitrary<'weekly' | 'yearly'>,
  periodId: fc.constantFrom(...PERIOD_IDS),
  entries: fc.uniqueArray(fc.integer({ min: 1, max: 9 }), { maxLength: 6 }).chain((ids) =>
    fc.tuple(...ids.map((id) => fc.record({ characterId: fc.constant(id), name: fc.constant(`c${id}`), count: fc.nat(3) })))),
  // Each character's image list: some tagged for a week, in any order.
  tagsByCharacter: fc.array(fc.array(fc.subarray([
    ...PERIOD_IDS.map((id) => `WIKI-${id}`), 'WIKI-2026-W310', 'wiki-2026-W32',
  ]), { maxLength: 3 }), { minLength: 9, maxLength: 9 }),
});

describe('rankings board presentation', () => {
  it('ranks the positive-count entries 1..n in board order and shows a week\'s own portrait first', async () => {
    const { character } = await generatedCatalogSource.loadDatasetCharacter('v53', 2);
    await fc.assert(
      fc.asyncProperty(scenario, async ({ period, periodId, entries, tagsByCharacter }) => {
        const characters = tagsByCharacter.map((imageTags, index) => ({
          ...character,
          id: index + 1,
          name: `c${index + 1}`,
          affiliation: '',
          images: imageTags.map((tags, position) => ({
            ...character.images[0]!, theme: 'default', tags, url: `/p/${index + 1}/${position}.webp`,
          })),
        }));
        const board: ApplauseRankingsBoardData = { period, periodId, entries };
        const { tryResolveBoardPresentation } = createBoardPresentation({
          getGalleryCharacters: async () => characters.map(projectDatasetGalleryCharacter),
        });

        const ranked = await tryResolveBoardPresentation(board);

        const shown = entries.filter(({ count }) => count > 0);
        expect(ranked.map(({ characterId, rank }) => [characterId, rank]))
          .toEqual(shown.map(({ characterId }, index) => [characterId, index + 1]));
        for (const entry of ranked) {
          const images = characters[entry.characterId - 1]!.images;
          const weekly = period === 'weekly'
            ? images.find(({ tags }) => tags.includes(`WIKI-${periodId}`))
            : undefined;
          expect(entry.portrait?.url).toBe((weekly ?? images[0])?.url);
          expect((entry.detailPortrait ?? entry.portrait)?.url).toBe(images[0]?.url);
        }
      }),
      { numRuns: 150, seed: 20261234 },
    );
  });
});
