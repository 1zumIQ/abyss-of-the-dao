import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import type { ApplauseRankingsBoardData } from '@daoyuan/applause/application';

import { createBoardPresentation } from './rankings-board-presentation';

const PERIOD_IDS = ['2026-W31', '2026-W32'] as const;

type Image = { theme: string; tags: string[]; url: string; width: number; height: number; blurDataURL: string };

const image = (url: string, tags: string[]): Image => ({ theme: 'default', tags, url, width: 640, height: 960, blurDataURL: 'data:x' });

const scenario = fc.record({
  period: fc.constantFrom('weekly', 'yearly') as fc.Arbitrary<'weekly' | 'yearly'>,
  periodId: fc.constantFrom(...PERIOD_IDS),
  entries: fc.uniqueArray(fc.integer({ min: 1, max: 9 }), { maxLength: 6 }).chain((ids) =>
    fc.tuple(...ids.map((id) => fc.record({ characterId: fc.constant(id), name: fc.constant(`c${id}`), count: fc.nat(3) })))),
  // Each character's image list: some tagged for a week, in any order.
  tagsByCharacter: fc.array(fc.array(fc.subarray([...PERIOD_IDS].map((id) => `WIKI-${id}`)), { maxLength: 3 }), { minLength: 9, maxLength: 9 }),
});

describe('rankings board presentation', () => {
  it('ranks the positive-count entries 1..n in board order and shows a week\'s own portrait first', async () => {
    await fc.assert(
      fc.asyncProperty(scenario, async ({ period, periodId, entries, tagsByCharacter }) => {
        const characters = tagsByCharacter.map((imageTags, index) => ({
          id: index + 1,
          name: `c${index + 1}`,
          affiliation: '',
          images: imageTags.map((tags, position) => image(`/p/${index + 1}/${position}.webp`, tags)),
        }));
        const board: ApplauseRankingsBoardData = { period, periodId, generatedAt: '2026-08-07T12:00:00.000Z', entries };
        const { tryResolveBoardPresentation } = createBoardPresentation({
          getVersionDataset: async () => ({ characters }) as never,
        });

        const presentation = await tryResolveBoardPresentation(board);

        const shown = entries.filter(({ count }) => count > 0);
        expect(presentation.entries.map(({ characterId, rank }) => [characterId, rank]))
          .toEqual(shown.map(({ characterId }, index) => [characterId, index + 1]));
        for (const entry of presentation.entries) {
          const images = characters[entry.characterId - 1]!.images;
          const weekly = period === 'weekly'
            ? images.find(({ tags }) => tags.includes(`WIKI-${periodId}`))
            : undefined;
          if (weekly) expect(entry.portrait?.url).toBe(weekly.url);
        }
      }),
      { numRuns: 150, seed: 20261234 },
    );
  });
});
