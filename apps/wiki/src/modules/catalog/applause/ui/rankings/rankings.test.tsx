import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { RankingsBoardPresentationEntry } from '@/modules/catalog/applause/application';

import { RankingsBoard } from './RankingsBoard';
import { RankingsBoardChrome } from './RankingsBoardChrome';
import { RankingsBoardList } from './RankingsBoardList';
import { RankingsBoardUnavailable } from './RankingsBoardUnavailable';
import { RankingsPeriodNav } from './RankingsPeriodNav';
import { RankingsPodium } from './RankingsPodium';

const selectedSegmentsMock = vi.hoisted(() => vi.fn((): string[] => []));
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

describe('RankingsBoard', () => {
  it('seats the top three on the podium and lists the remaining standings', () => {
    render(
      <RankingsBoard
        entries={[
          entryOf({ rank: 1, name: '甲', count: 9 }),
          entryOf({ rank: 2, name: '乙', count: 7 }),
          entryOf({ rank: 3, name: '丙', count: 5 }),
          entryOf({ rank: 4, name: '丁', count: 3 }),
          entryOf({ rank: 5, name: '戊', count: 1 }),
        ]}
      />,
    );

    const podium = screen.getByRole('list', { name: 'Top three this period' });
    expect(within(podium).getAllByRole('link').map((link) => link.textContent)).toEqual([
      expect.stringContaining('甲'),
      expect.stringContaining('乙'),
      expect.stringContaining('丙'),
    ]);
    const standings = screen.getByRole('region', { name: 'Standings' });
    expect(within(standings).getByText('5 characters ranked')).toBeInTheDocument();
    expect(within(standings).getAllByRole('listitem')).toHaveLength(2);
  });

  it('renders an empty state for a period without applause', () => {
    render(<RankingsBoard entries={[]} />);

    expect(screen.getByRole('status')).toHaveTextContent('No applause yet');
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('RankingsPeriodNav', () => {
  it('links each board kind to its latest period and marks the active kind', () => {
    render(
      <RankingsPeriodNav
        active="weekly"
        latest={{ weekly: '2026-W31', monthly: '2026-07', yearly: '2026' }}
        periods={{ weekly: ['2026-W30', '2026-W31'], monthly: ['2026-07'], yearly: ['2026'] }}
        currentPeriodId="2026-W31"
        previousHref={'/applause/rankings/weekly/2026-W30'}
      />,
    );

    expect(screen.getByRole('link', { name: 'Weekly' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Weekly' })).toHaveAttribute(
      'href',
      '/applause/rankings/weekly/2026-W31',
    );
    expect(screen.getByRole('link', { name: 'Monthly' })).toHaveAttribute(
      'href',
      '/applause/rankings/monthly/2026-07',
    );
    expect(screen.getByRole('link', { name: 'Previous period' })).toHaveAttribute(
      'href',
      '/applause/rankings/weekly/2026-W30',
    );
    expect(screen.queryByRole('link', { name: 'Next period' })).toBeNull();
  });

  it('names the current period with its Beijing calendar span', () => {
    render(
      <RankingsPeriodNav
        active="weekly"
        latest={{ weekly: '2026-W31' }}
        periods={{ weekly: ['2026-W31'], monthly: [], yearly: [] }}
        currentPeriodId="2026-W31"
      />,
    );

    expect(screen.getByRole('button', { name: /Select a ranking period/ })).toHaveTextContent(
      'Week 31Jul 27 – Aug 2, 2026',
    );
  });

  it('renders a disabled kind instead of a dead link when a kind has no periods yet', () => {
    render(
      <RankingsPeriodNav
        active="yearly"
        latest={{ yearly: '2026' }}
        periods={{ weekly: [], monthly: [], yearly: ['2026'] }}
      />,
    );

    expect(screen.queryByRole('link', { name: 'Weekly' })).toBeNull();
    expect(screen.getByText('Weekly')).toHaveAttribute('aria-disabled', 'true');
  });
});

describe('RankingsBoardChrome', () => {
  const latest = { weekly: '2026-W31', monthly: '2026-07', yearly: '2026' };
  const periods = {
    weekly: ['2026-W30', '2026-W31'],
    monthly: ['2026-06', '2026-07'],
    yearly: ['2025', '2026'],
  } as const;

  it('derives the active kind, period and chronological siblings from the route segments', () => {
    selectedSegmentsMock.mockReturnValue(['weekly', '2026-W31']);

    render(<RankingsBoardChrome latest={latest} periods={periods} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Rankings' })).toBeInTheDocument();
    expect(screen.getByText('Final results')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Weekly' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: /Select a ranking period/ })).toHaveTextContent('Week 31');
    expect(screen.getByRole('link', { name: 'Previous period' })).toHaveAttribute(
      'href',
      '/applause/rankings/weekly/2026-W30',
    );
    expect(screen.queryByRole('link', { name: 'Next period' })).toBeNull();
  });

  it('exposes both siblings for a middle period of another kind', () => {
    selectedSegmentsMock.mockReturnValue(['monthly', '2026-06']);

    render(<RankingsBoardChrome latest={latest} periods={periods} />);

    expect(screen.getByRole('link', { name: 'Monthly' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: /Select a ranking period/ })).toHaveTextContent('June 2026');
    expect(screen.getByRole('link', { name: 'Next period' })).toHaveAttribute(
      'href',
      '/applause/rankings/monthly/2026-07',
    );
  });

  it('marks the open year as in progress', () => {
    selectedSegmentsMock.mockReturnValue(['yearly', '2026']);

    render(<RankingsBoardChrome latest={latest} periods={periods} />);

    expect(screen.getByText('In progress')).toBeInTheDocument();
    expect(screen.queryByText('Final results')).toBeNull();
  });

  it('falls back to the weekly board without siblings outside period routes', () => {
    selectedSegmentsMock.mockReturnValue([]);

    render(<RankingsBoardChrome latest={latest} periods={periods} />);

    expect(screen.getByRole('link', { name: 'Weekly' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByRole('link', { name: 'Previous period' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Next period' })).toBeNull();
  });
});

describe('RankingsPeriodPicker', () => {
  it('lists the active kind newest first with the current and latest periods marked', async () => {
    render(
      <RankingsPeriodNav
        active="weekly"
        latest={{ weekly: '2026-W31', monthly: '2026-07', yearly: '2026' }}
        periods={{ weekly: ['2026-W30', '2026-W31'], monthly: ['2026-07'], yearly: ['2026'] }}
        currentPeriodId="2026-W30"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Select a ranking period/ }));

    const list = await screen.findByRole('list', { name: 'Weekly rankings periods · 2026' });
    const links = within(list).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/applause/rankings/weekly/2026-W31',
      '/applause/rankings/weekly/2026-W30',
    ]);
    expect(links[0]).toHaveTextContent('Latest');
    expect(links[1]).toHaveAttribute('aria-current', 'page');
    expect(links[1]).toHaveTextContent('Jul 20 – Jul 26');
  });

  it('offers months as named calendar cells', async () => {
    render(
      <RankingsPeriodNav
        active="monthly"
        latest={{ monthly: '2026-08' }}
        periods={{ weekly: [], monthly: ['2026-07', '2026-08'], yearly: ['2026'] }}
        currentPeriodId="2026-08"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Select a ranking period/ }));

    expect(await screen.findByRole('link', { name: 'July 2026' })).toHaveAttribute(
      'href',
      '/applause/rankings/monthly/2026-07',
    );
    expect(screen.getByRole('link', { name: 'August 2026' })).toHaveAttribute('aria-current', 'page');
  });

  it('marks the open year as in progress', async () => {
    render(
      <RankingsPeriodNav
        active="yearly"
        latest={{ yearly: '2026' }}
        periods={{ weekly: [], monthly: [], yearly: ['2025', '2026'] }}
        currentPeriodId="2025"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Select a ranking period/ }));

    expect(await screen.findByRole('link', { name: /2026/ })).toHaveTextContent('In progress');
    expect(screen.getByRole('link', { name: /2025/ })).not.toHaveTextContent('In progress');
  });
});

describe('RankingsBoardUnavailable', () => {
  it('renders the unavailable state', () => {
    render(<RankingsBoardUnavailable titleId="test-unavailable" title="Weekly rankings · 2026-W31" />);

    expect(screen.getByText("Weekly rankings · 2026-W31")).toBeInTheDocument();
    expect(screen.getByText("Rankings data is currently unavailable. Try again later.")).toBeInTheDocument();
  });
});
