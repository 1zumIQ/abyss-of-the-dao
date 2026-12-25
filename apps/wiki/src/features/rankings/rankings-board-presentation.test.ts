import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ApplauseRankingsBoardData } from '@/features/rankings/rankings-presentation';

const getVersionDatasetMock = vi.hoisted(() => vi.fn());


function boardOf(entries: { characterId: number; name: string; count: number }[]): ApplauseRankingsBoardData {
  return {
    period: 'weekly',
    periodId: '2026-W31',
    entries,
  };
}

async function loadResolver() {
  const mod = await import("./rankings-board-presentation");
  return mod.createBoardPresentation({ getVersionDataset: getVersionDatasetMock }).tryResolveBoardPresentation;
}

describe('tryResolveBoardPresentation', () => {
  beforeEach(() => {
    vi.resetModules();
    getVersionDatasetMock.mockReset();
  });

  it('ranks positive-count entries and enriches them from the default-version dataset', async () => {
    getVersionDatasetMock.mockResolvedValue({
      characters: [
        {
          id: 1,
          name: '甲',
          affiliation: '青云宗',
          images: [{
            theme: 'default',
            tags: [],
            url: '/portraits/1.webp',
            width: 640,
            height: 960,
            blurDataURL: 'data:1',
          }],
        },
        { id: 2, name: '乙', affiliation: '' },
      ],
    });
    const resolve = await loadResolver();

    const entries = await resolve(boardOf([
      { characterId: 1, name: '甲', count: 1234 },
      { characterId: 2, name: '乙', count: 5 },
      { characterId: 3, name: '丙', count: 0 },
    ]));

    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      rank: 1,
      characterId: 1,
      name: '甲',
      count: 1234,
      formattedCount: '1,234',
      affiliation: '青云宗',
    });
    expect(entries[0].portrait?.url).toBe('/portraits/1.webp');
    expect(entries[0].href).toContain('/characters/%E7%94%B2');
    expect(entries[1]).toMatchObject({ rank: 2, characterId: 2, name: '乙' });
    expect(entries[1].portrait).toBeUndefined();
    expect(entries[1].affiliation).toBeUndefined();
  });

  it('gives a placeholder to the podium portraits but not to the avatars below them', async () => {
    const ids = [1, 2, 3, 4, 5];
    getVersionDatasetMock.mockResolvedValue({
      characters: ids.map((id) => ({
        id,
        images: [{
          theme: 'default', tags: [], url: `/portraits/${id}.webp`, width: 640, height: 960, blurDataURL: `data:${id}`,
        }],
      })),
    });
    const resolve = await loadResolver();

    const entries = await resolve(boardOf(ids.map((characterId) => ({ characterId, name: `c${characterId}`, count: 9 }))));

    expect(entries.map(({ portrait }) => portrait?.url)).toEqual(ids.map((id) => `/portraits/${id}.webp`));
    expect(entries.map(({ portrait }) => portrait?.blurDataURL)).toEqual(['data:1', 'data:2', 'data:3', undefined, undefined]);
  });

  it('still emits names and links when the catalog dataset fails', async () => {
    getVersionDatasetMock.mockRejectedValue(new Error('dataset unavailable'));
    const resolve = await loadResolver();

    const entries = await resolve(boardOf([
      { characterId: 1, name: '甲', count: 9 },
    ]));

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ rank: 1, name: '甲', count: 9 });
    expect(entries[0].portrait).toBeUndefined();
    expect(entries[0].href).toContain('/characters/%E7%94%B2');
  });

  it('fails on unusable published bytes instead of degrading the stored board', async () => {
    const unusable = Object.assign(new Error('Missing published value'), { name: 'WikiDatasetUnavailableError' });
    getVersionDatasetMock.mockRejectedValue(unusable);
    const resolve = await loadResolver();

    await expect(resolve(boardOf([{ characterId: 1, name: '甲', count: 9 }]))).rejects.toBe(unusable);
  });

  it.each([
    ['weekly', '2026-W33', '/portraits/swimsuit.webp'],
    ['weekly', '2026-W35', '/portraits/qipao.webp'],
    ['weekly', '2026-W32', '/portraits/default.webp'],
    ['weekly', '2026-W53', '/portraits/year-end.webp'],
    ['weekly', '2027-W01', '/portraits/new-year.webp'],
    ['monthly', '2026-08', '/portraits/default.webp'],
    ['yearly', '2026', '/portraits/default.webp'],
  ] as const)('selects the portrait for the displayed %s period %s', async (period, periodId, expectedUrl) => {
    const image = (url: string, theme: string, tags: string[]) => ({
      url: `/portraits/${url}.webp`, theme, tags, width: 640, height: 960, blurDataURL: 'data:portrait',
    });
    getVersionDatasetMock.mockResolvedValue({
      characters: [{
        id: 1,
        images: [
          image('default', 'default', []),
          image('near-match', 'special', ['WIKI-2026-W330', 'wiki-2026-W33']),
          image('swimsuit', 'swimsuit', ['event', 'WIKI-2026-W33']),
          image('second-match', 'special', ['WIKI-2026-W33']),
          image('qipao', 'qipao', ['WIKI-2026-W35']),
          image('year-end', 'jk', ['WIKI-2026-W53']),
          image('new-year', 'magic', ['WIKI-2027-W01']),
        ],
      }],
    });
    const resolve = await loadResolver();
    const board = {
      ...boardOf([{ characterId: 1, name: '甲', count: 9 }]),
      period,
      periodId,
    };

    const entries = await resolve(board);

    expect(entries[0].portrait).toEqual({
      url: expectedUrl, width: 640, height: 960, blurDataURL: 'data:portrait',
    });
  });
});
