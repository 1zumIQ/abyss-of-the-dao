// @vitest-environment node

import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const enumerateWeeklyBoardParamsMock = vi.hoisted(() =>
  vi.fn(() => ['2026-W29', '2026-W30', '2026-W31']),
);
const redirectMock = vi.hoisted(() => vi.fn());

vi.mock('@/features/rankings/rankings-board', () => ({
  enumerateWeeklyBoardParams: enumerateWeeklyBoardParamsMock,
}));

// The frame is the header, shell and chrome around the page's own content.
vi.mock('./_components/period-board', () => ({
  RankingsRouteFrame: ({ children }: { children: unknown }) => children,
}));

vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation');
  return createNextNavigationMock({ redirect: redirectMock });
});

import ApplauseRankingsLandingPage, { generateMetadata } from './page';

describe('applause rankings landing page', () => {
  beforeEach(() => {
    enumerateWeeklyBoardParamsMock.mockReset();
    enumerateWeeklyBoardParamsMock.mockReturnValue(['2026-W29', '2026-W30', '2026-W31']);
    redirectMock.mockReset();
  });

  it('localizes rankings metadata from the route language', async () => {
    const metadata = await generateMetadata({ params: Promise.resolve({ locale: 'zh' }) });
    expect(metadata.title).toContain('排行榜');
    expect(metadata.description).toContain('周榜、月榜与年榜');
  });

  it.each([
    ['en', '/applause/rankings/weekly/2026-W31'],
    ['zh', '/zh/applause/rankings/weekly/2026-W31'],
  ])('redirects a %s reader to the latest weekly board in that language', async (locale, location) => {
    await ApplauseRankingsLandingPage({ params: Promise.resolve({ locale }) });

    expect(redirectMock).toHaveBeenCalledWith(location);
  });

  it('renders the unavailable state when no closed week exists yet', async () => {
    enumerateWeeklyBoardParamsMock.mockReturnValue([]);

    const markup = await renderToString(await ApplauseRankingsLandingPage({ params: Promise.resolve({ locale: 'en' }) }));

    expect(redirectMock).not.toHaveBeenCalled();
    expect(markup).toContain('Rankings unavailable');
  });
});
