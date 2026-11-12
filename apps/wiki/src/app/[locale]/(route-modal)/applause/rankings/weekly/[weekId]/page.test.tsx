// @vitest-environment node

import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ApplauseRankingsBoardData } from '@daoyuan/applause/application';

const tryResolveRankingsBoardMock = vi.hoisted(() => vi.fn());
const tryResolveBoardPresentationMock = vi.hoisted(() => vi.fn());

vi.mock('@/features/rankings/rankings-board', () => ({
  enumerateWeeklyBoardParams: () => ['2026-W27'],
  isBoardPeriodId: (_kind: string, value: string) => /^\d{4}-W\d{2}$/.test(value),
}));
vi.mock('@/platform/applause', () => ({
  tryResolveWikiRankingsBoard: tryResolveRankingsBoardMock,
  tryResolveWikiBoardPresentation: tryResolveBoardPresentationMock,
}));

vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation');
  return createNextNavigationMock({});
});

import { RankingsPeriodBoard } from '../../_components/period-board';
import { generateStaticParams } from './page';

function mockBoardReady() {
  tryResolveRankingsBoardMock.mockImplementation(async (_kind: string, weekId: string) => ({
    period: 'weekly' as const,
    periodId: weekId,
    generatedAt: '2026-08-07T12:00:00.000Z',
    entries: [
      { characterId: 1, name: '甲', count: 9 },
      { characterId: 2, name: '乙', count: 5 },
      { characterId: 3, name: '丙', count: 0 },
    ],
  }));
  tryResolveBoardPresentationMock.mockImplementation(async (board: ApplauseRankingsBoardData) => ({
    period: board.period,
    periodId: board.periodId,
    entries: board.entries
      .filter((entry) => entry.count > 0)
      .map((entry, index) => ({
        rank: index + 1,
        characterId: entry.characterId,
        name: entry.name,
        count: entry.count,
        formattedCount: String(entry.count),
        href: `/v53/characters/${encodeURIComponent(entry.name)}`,
      })),
  }));
}

describe('weekly rankings board page', () => {
  beforeEach(() => {
    tryResolveRankingsBoardMock.mockReset();
    tryResolveBoardPresentationMock.mockReset();
  });

  it('maps enumerated weeks to static params', () => {
    expect(generateStaticParams()).toEqual([{ weekId: '2026-W27' }]);
  });

  it('renders the podium board for a period outside generateStaticParams on first visit', async () => {
    mockBoardReady();
    // '2026-W99' is a well-formed but never-enumerated cycle: with
    // dynamicParams enabled the page's board must render it on demand.
    const markup = await renderToString(
      await RankingsPeriodBoard({ kind: 'weekly', periodId: '2026-W99' }),
    );

    expect(markup).toContain('甲');
    expect(markup).toContain('乙');
    expect(markup).not.toContain('丙');
    expect(markup).not.toContain('Rankings data is currently unavailable');
    expect(tryResolveRankingsBoardMock).toHaveBeenCalledWith('weekly', '2026-W99');
  });

  it('renders the unavailable state instead of throwing when the resolver fails', async () => {
    tryResolveRankingsBoardMock.mockResolvedValue(undefined);

    const markup = await renderToString(
      await RankingsPeriodBoard({ kind: 'weekly', periodId: '2026-W27' }),
    );

    expect(markup).toContain('Rankings data is currently unavailable');
    expect(markup).toContain("Weekly rankings · 2026-W27");
  });
});
