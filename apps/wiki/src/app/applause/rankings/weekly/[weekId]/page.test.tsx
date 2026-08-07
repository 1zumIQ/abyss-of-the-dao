import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/modules/catalog/applause/server', () => ({
  enumerateWeeklyBoardParams: () => ['2026-W27'],
  isWeeklyBoardPeriodId: (value: string) => /^\d{4}-W\d{2}$/.test(value),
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

import WeeklyRankingsBoardPage from './page';

describe('weekly rankings board page', () => {
  it('renders an ordered board for a period outside generateStaticParams on first visit', async () => {
    // '2026-W99' is a well-formed but never-enumerated cycle: with
    // dynamicParams enabled the page itself must render it on demand.
    const markup = await renderToString(
      await WeeklyRankingsBoardPage({ params: Promise.resolve({ weekId: '2026-W99' }) }),
    );

    expect(markup).toContain('2026-W99');
    expect(markup).toContain('甲');
    expect(markup).toContain('乙');
    expect(markup).not.toContain('数据暂不可用');
  });

  it('renders the unavailable skeleton instead of throwing when the resolver fails', async () => {
    const { tryResolveWeeklyRankingsBoard } = await import('@/modules/catalog/applause/server');
    vi.mocked(tryResolveWeeklyRankingsBoard).mockResolvedValueOnce(undefined);

    const markup = await renderToString(
      await WeeklyRankingsBoardPage({ params: Promise.resolve({ weekId: '2026-W31' }) }),
    );

    expect(markup).toContain('数据暂不可用，请稍后再试');
  });
});
