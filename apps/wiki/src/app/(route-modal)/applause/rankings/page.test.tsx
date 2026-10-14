import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const enumerateWeeklyBoardParamsMock = vi.hoisted(() =>
  vi.fn(() => ['2026-W29', '2026-W30', '2026-W31']),
);
const redirectMock = vi.hoisted(() => vi.fn());

vi.mock('@/modules/catalog/applause/server', () => ({
  enumerateWeeklyBoardParams: enumerateWeeklyBoardParamsMock,
}));

vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@/tooling/testing/mock-next-navigation');
  return createNextNavigationMock({ redirect: redirectMock });
});

import ApplauseRankingsLandingPage from './page';

describe('applause rankings landing page', () => {
  beforeEach(() => {
    enumerateWeeklyBoardParamsMock.mockReset();
    enumerateWeeklyBoardParamsMock.mockReturnValue(['2026-W29', '2026-W30', '2026-W31']);
    redirectMock.mockReset();
  });

  it('redirects to the latest weekly board instead of rendering an overview', async () => {
    await ApplauseRankingsLandingPage();

    expect(redirectMock).toHaveBeenCalledWith('/applause/rankings/weekly/2026-W31');
  });

  it('renders the unavailable state when no closed week exists yet', async () => {
    enumerateWeeklyBoardParamsMock.mockReturnValue([]);

    const markup = await renderToString(await ApplauseRankingsLandingPage());

    expect(redirectMock).not.toHaveBeenCalled();
    expect(markup).toContain('Rankings data is currently unavailable');
  });
});
