import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { RankingsBoardPresentationEntry } from '@/modules/catalog/applause/application';

import { RankingsBoardChrome } from './RankingsBoardChrome';
import { RankingsBoardList } from './RankingsBoardList';
import { RankingsBoardUnavailable } from './RankingsBoardUnavailable';
import { RankingsPeriodNav } from './RankingsPeriodNav';
import { RankingsPodium } from './RankingsPodium';

const selectedSegmentsMock = vi.hoisted(() => vi.fn((): string[] => []));
const openSettingsMock = vi.hoisted(() => vi.fn());

vi.mock('@/modules/auth/client/AuthProvider', () => ({
  useAuth: () => ({ openSettings: openSettingsMock }),
}));

vi.mock('next/link', async () => {
  const React = await vi.importActual<typeof import('react')>('react');

  return {
    __esModule: true,
    default: ({
      href,
      prefetch: _prefetch,
      children,
      ...props
    }: {
      href: string;
      prefetch?: boolean | null;
      children?: ReactNode;
    }) => React.createElement('a', {
      href,
      ...props,
    }, children),
    useLinkStatus: () => ({ pending: false }),
  };
});

vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@/tooling/testing/mock-next-navigation');
  return createNextNavigationMock({ useSelectedLayoutSegments: selectedSegmentsMock });
});

// The mobile chrome registers into the app-level MobileShell context, which
// component-level tests do not mount.
vi.mock('./RankingsMobileChrome', () => ({ RankingsMobileChrome: () => null }));

function entryOf(
  partial: Partial<RankingsBoardPresentationEntry> & Pick<RankingsBoardPresentationEntry, 'rank' | 'name'>,
): RankingsBoardPresentationEntry {
  return {
    characterId: partial.rank,
    count: 0,
    formattedCount: '0',
    href: `/v53/characters/${encodeURIComponent(partial.name)}`,
    ...partial,
  };
}

describe('RankingsPodium', () => {
  it('seats the top three with rank badges and character links', () => {
    const { container } = render(
      <RankingsPodium
        entries={[
          entryOf({ rank: 1, name: '甲', count: 9, formattedCount: '9' }),
          entryOf({ rank: 2, name: '乙', count: 5, formattedCount: '5' }),
          entryOf({ rank: 3, name: '丙', count: 3, formattedCount: '3' }),
        ]}
      />,
    );

    const firstLink = screen.getByRole('link', { name: /甲/ });
    expect(container.querySelector('img[src*="rank-logos/runtime/2x/rank-1.webp"]')).not.toBeNull();
    expect(firstLink).toHaveAttribute(
      'href',
      `/v53/characters/${encodeURIComponent('甲')}`,
    );

  });
});

describe('RankingsBoardList', () => {
  it('uses rank-logo badges through seventh place and serif numerals beyond', () => {
    const { container } = render(
      <RankingsBoardList
        entries={[
          entryOf({ rank: 7, name: '庚' }),
          entryOf({ rank: 8, name: '辛' }),
        ]}
      />,
    );

    expect(container.querySelector('img[src*="rank-logos/runtime/rank-7.webp"]')).not.toBeNull();
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[1].textContent).toContain('8');
    expect(rows[1].textContent).toContain('辛');
  });

  it('renders nothing for an empty board', () => {
    const { container } = render(<RankingsBoardList entries={[]} />);
    expect(container.firstChild).toBeNull();
  });
});

describe('RankingsPeriodNav', () => {
  it('links each view to the latest period and marks the active segment', () => {
    render(
      <RankingsPeriodNav
        active="weekly"
        latest={{ weekly: '2026-W31', monthly: '2026-07', yearly: '2026' }}
        periods={{ weekly: ['2026-W30', '2026-W31'], monthly: ['2026-07'], yearly: ['2026'] }}
        currentPeriodId="2026-W31"
        previousHref={'/applause/rankings/weekly/2026-W30'}
      />,
    );

    expect(screen.getByRole('link', { name: "Weekly rankings" })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: "Weekly rankings" })).toHaveAttribute(
      'href',
      '/applause/rankings/weekly/2026-W31',
    );
    expect(screen.getByRole('link', { name: "Monthly rankings" })).toHaveAttribute(
      'href',
      '/applause/rankings/monthly/2026-07',
    );
    // Desktop arrows and mobile text links share semantics and coexist across breakpoints.
    const previousLinks = screen.getAllByRole('link', { name: "Previous period" });
    expect(previousLinks).toHaveLength(2);
    for (const link of previousLinks) {
      expect(link).toHaveAttribute('href', '/applause/rankings/weekly/2026-W30');
    }
    expect(screen.queryByRole('link', { name: "Next period" })).toBeNull();
  });

  it('renders a disabled segment instead of a dead link when a kind has no periods yet', () => {
    render(
      <RankingsPeriodNav
        active="yearly"
        latest={{ yearly: '2026' }}
        periods={{ weekly: [], monthly: [], yearly: ['2026'] }}
      />,
    );

    expect(screen.queryByRole('link', { name: "Weekly rankings" })).toBeNull();
    expect(screen.getByText("Weekly rankings")).toHaveAttribute('aria-disabled', 'true');
  });
});

describe('RankingsBoardChrome', () => {
  const latest = { weekly: '2026-W31', monthly: '2026-07', yearly: '2026' };
  const periods = {
    weekly: ['2026-W30', '2026-W31'],
    monthly: ['2026-06', '2026-07'],
    yearly: ['2026'],
  } as const;

  it('opens shared settings without a standalone language selector', () => {
    openSettingsMock.mockClear();
    render(<RankingsBoardChrome latest={latest} periods={periods} />);

    expect(screen.queryByRole('combobox', { name: "Language" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: "Settings" }));
    expect(openSettingsMock).toHaveBeenCalledTimes(1);
  });

  it('derives the subtitle and chronological siblings from the route segments', () => {
    selectedSegmentsMock.mockReturnValue(['weekly', '2026-W31']);

    render(<RankingsBoardChrome latest={latest} periods={periods} />);

    expect(screen.getByText("Weekly rankings · 2026-W31")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: "Weekly rankings" })).toHaveAttribute('aria-current', 'page');
    const previousLinks = screen.getAllByRole('link', { name: "Previous period" });
    for (const link of previousLinks) {
      expect(link).toHaveAttribute('href', '/applause/rankings/weekly/2026-W30');
    }
    expect(screen.queryByRole('link', { name: "Next period" })).toBeNull();
  });

  it('exposes both siblings for a middle period of another kind', () => {
    selectedSegmentsMock.mockReturnValue(['monthly', '2026-06']);

    render(<RankingsBoardChrome latest={latest} periods={periods} />);

    expect(screen.getByText("Monthly rankings · 2026-06")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: "Monthly rankings" })).toHaveAttribute('aria-current', 'page');
    expect(screen.getAllByRole('link', { name: "Next period" })[0]).toHaveAttribute(
      'href',
      '/applause/rankings/monthly/2026-07',
    );
  });

  it('falls back to the weekly board without siblings outside period routes', () => {
    selectedSegmentsMock.mockReturnValue([]);

    render(<RankingsBoardChrome latest={latest} periods={periods} />);

    expect(screen.getByRole('link', { name: "Weekly rankings" })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByRole('link', { name: "Previous period" })).toBeNull();
    expect(screen.queryByRole('link', { name: "Next period" })).toBeNull();
  });
});

describe('RankingsPeriodPicker', () => {
  it('opens the archive popover with the active kind and the current period marked', async () => {
    render(
      <RankingsPeriodNav
        active="weekly"
        latest={{ weekly: '2026-W31', monthly: '2026-07', yearly: '2026' }}
        periods={{ weekly: ['2026-W30', '2026-W31'], monthly: ['2026-07'], yearly: ['2026'] }}
        currentPeriodId="2026-W31"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: "Select a ranking period" }));

    expect(await screen.findByRole('link', { name: '2026-W30' })).toHaveAttribute(
      'href',
      '/applause/rankings/weekly/2026-W30',
    );
    expect(screen.getByRole('link', { name: '2026-W31' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('switches kind tabs and marks the open year as in-progress', async () => {
    render(
      <RankingsPeriodNav
        active="weekly"
        latest={{ weekly: '2026-W31', monthly: '2026-07', yearly: '2026' }}
        periods={{ weekly: ['2026-W31'], monthly: ['2026-07'], yearly: ['2026'] }}
        currentPeriodId="2026-W31"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: "Select a ranking period" }));
    fireEvent.click(await screen.findByRole('button', { name: "Yearly rankings" }));

    expect(screen.getByRole('link', { name: /2026/ })).toHaveAttribute(
      'href',
      '/applause/rankings/yearly/2026',
    );
    expect(screen.getByText("In progress")).toBeInTheDocument();
  });

  it('disables tabs without any period history', async () => {
    render(
      <RankingsPeriodNav
        active="yearly"
        latest={{ yearly: '2026' }}
        periods={{ weekly: [], monthly: [], yearly: ['2026'] }}
        currentPeriodId="2026"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: "Select a ranking period" }));

    expect(await screen.findByRole('button', { name: "Weekly rankings" })).toBeDisabled();
    expect(screen.getByRole('button', { name: "Monthly rankings" })).toBeDisabled();
  });
});

describe('RankingsBoardUnavailable', () => {
  it('renders the unavailable state', () => {
    render(<RankingsBoardUnavailable titleId="test-unavailable" title="Weekly rankings · 2026-W31" />);

    expect(screen.getByText("Weekly rankings · 2026-W31")).toBeInTheDocument();
    expect(screen.getByText("Rankings data is currently unavailable. Try again later.")).toBeInTheDocument();
  });
});
