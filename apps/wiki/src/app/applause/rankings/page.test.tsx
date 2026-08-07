import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/modules/catalog/applause/server', () => ({
  enumerateWeeklyBoardParams: () => ['2026-W31', '2026-W30', '2026-W29'],
  enumerateMonthlyBoardParams: () => ['2026-07'],
  enumerateYearlyBoardParams: () => ['2026'],
  tryResolveWeeklyRankingsBoard: vi.fn(async (weekId: string) => ({
    period: 'weekly' as const,
    periodId: weekId,
    generatedAt: '2026-08-07T12:00:00.000Z',
    entries: [
      { characterId: 1, name: '甲', count: 9 },
      { characterId: 2, name: '乙', count: 5 },
      { characterId: 3, name: '丙', count: 0 },
    ],
  })),
}));

vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@/tooling/testing/mock-next-navigation');
  return createNextNavigationMock({});
});

import ApplauseRankingsLandingPage from './page';

describe('applause rankings landing page', () => {
  it('renders the latest-week preview, period indexes, and tab anchor targets', async () => {
    const markup = await renderToString(await ApplauseRankingsLandingPage());

    expect(markup).toContain('上周点赞 Top 5');
    expect(markup).toContain('甲');
    expect(markup).toContain('查看完整周榜');
    expect(markup).toContain('href="/applause/rankings/weekly/2026-W31"');
    for (const id of ['weekly', 'monthly', 'yearly']) {
      expect(markup).toContain(`id="${id}"`);
    }
  });

  it('hides the preview without throwing when the latest week board is unavailable', async () => {
    const { tryResolveWeeklyRankingsBoard } = await import('@/modules/catalog/applause/server');
    vi.mocked(tryResolveWeeklyRankingsBoard).mockResolvedValueOnce(undefined);

    const markup = await renderToString(await ApplauseRankingsLandingPage());

    expect(markup).not.toContain('上周点赞 Top 5');
    expect(markup).not.toContain('数据暂不可用');
    expect(markup).toContain('id="weekly"');
  });
});
