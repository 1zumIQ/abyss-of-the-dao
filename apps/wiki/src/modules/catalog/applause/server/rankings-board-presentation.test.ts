import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ApplauseRankingsBoardData } from '@/modules/catalog/applause/application';

const getVersionDatasetMock = vi.hoisted(() => vi.fn());

vi.mock('@/modules/catalog/character/query', () => ({
  getVersionDataset: getVersionDatasetMock,
}));

function boardOf(entries: { characterId: number; name: string; count: number }[]): ApplauseRankingsBoardData {
  return {
    period: 'weekly',
    periodId: '2026-W31',
    generatedAt: '2026-08-07T12:00:00.000Z',
    entries,
  };
}

async function loadResolver() {
  const mod = await import('./rankings-board-presentation');
  return mod.tryResolveBoardPresentation;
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

    const presentation = await resolve(boardOf([
      { characterId: 1, name: '甲', count: 1234 },
      { characterId: 2, name: '乙', count: 5 },
      { characterId: 3, name: '丙', count: 0 },
    ]));

    expect(presentation.entries).toHaveLength(2);
    expect(presentation.entries[0]).toMatchObject({
      rank: 1,
      characterId: 1,
      name: '甲',
      count: 1234,
      formattedCount: '1,234',
      affiliation: '青云宗',
    });
    expect(presentation.entries[0].portrait?.url).toBe('/portraits/1.webp');
    expect(presentation.entries[0].href).toContain('/characters/%E7%94%B2');
    expect(presentation.entries[1]).toMatchObject({ rank: 2, characterId: 2, name: '乙' });
    expect(presentation.entries[1].portrait).toBeUndefined();
    expect(presentation.entries[1].affiliation).toBeUndefined();
  });

  it('still emits names and links when the catalog dataset fails', async () => {
    getVersionDatasetMock.mockRejectedValue(new Error('dataset unavailable'));
    const resolve = await loadResolver();

    const presentation = await resolve(boardOf([
      { characterId: 1, name: '甲', count: 9 },
    ]));

    expect(presentation.entries).toHaveLength(1);
    expect(presentation.entries[0]).toMatchObject({ rank: 1, name: '甲', count: 9 });
    expect(presentation.entries[0].portrait).toBeUndefined();
    expect(presentation.entries[0].href).toContain('/characters/%E7%94%B2');
  });
});
