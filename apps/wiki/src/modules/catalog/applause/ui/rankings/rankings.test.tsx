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

vi.mock('next/link', async () => {
  const React = await vi.importActual<typeof import('react')>('react');

  return {
    __esModule: true,
    default: ({
      href,
      prefetch,
      children,
      ...props
    }: {
      href: string;
      prefetch?: boolean | null;
      children?: ReactNode;
    }) => React.createElement('a', {
      href,
      ...(prefetch === undefined ? {} : { 'data-prefetch': String(prefetch) }),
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

    const items = container.querySelectorAll('.c-rankings-board__podium-item');
    expect(items).toHaveLength(3);
    expect(items[0].textContent).toContain('甲');
    expect(container.querySelector('img[src*="rank-logos/runtime/2x/rank-1.webp"]')).not.toBeNull();
    const firstLink = screen.getByRole('link', { name: /甲/ });
    expect(firstLink).toHaveAttribute(
      'href',
      `/v53/characters/${encodeURIComponent('甲')}`,
    );
    expect(firstLink).toHaveAttribute('data-prefetch', 'false');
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
    for (const link of screen.getAllByRole('link')) {
      expect(link).toHaveAttribute('data-prefetch', 'false');
    }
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

    expect(screen.getByRole('link', { name: '周榜' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: '周榜' })).toHaveAttribute(
      'href',
      '/applause/rankings/weekly/2026-W31',
    );
    expect(screen.getByRole('link', { name: '月榜' })).toHaveAttribute(
      'href',
      '/applause/rankings/monthly/2026-07',
    );
    // 桌面圆形箭头与移动端文字切换共享同一语义,断点外同时存在于 DOM
    const previousLinks = screen.getAllByRole('link', { name: '上一期' });
    expect(previousLinks).toHaveLength(2);
    for (const link of previousLinks) {
      expect(link).toHaveAttribute('href', '/applause/rankings/weekly/2026-W30');
    }
    for (const link of screen.getAllByRole('link')) {
      expect(link).toHaveAttribute('data-prefetch', 'false');
    }
    expect(screen.queryByRole('link', { name: '下一期' })).toBeNull();
  });

  it('renders a disabled segment instead of a dead link when a kind has no periods yet', () => {
    render(
      <RankingsPeriodNav
        active="yearly"
        latest={{ yearly: '2026' }}
        periods={{ weekly: [], monthly: [], yearly: ['2026'] }}
      />,
    );

    expect(screen.queryByRole('link', { name: '周榜' })).toBeNull();
    expect(screen.getByText('周榜')).toHaveAttribute('aria-disabled', 'true');
  });
});

describe('RankingsBoardChrome', () => {
  const latest = { weekly: '2026-W31', monthly: '2026-07', yearly: '2026' };
  const periods = {
    weekly: ['2026-W30', '2026-W31'],
    monthly: ['2026-06', '2026-07'],
    yearly: ['2026'],
  } as const;

  it('derives the subtitle and chronological siblings from the route segments', () => {
    selectedSegmentsMock.mockReturnValue(['weekly', '2026-W31']);

    render(<RankingsBoardChrome latest={latest} periods={periods} />);

    expect(screen.getByText('周榜 · 2026-W31')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '周榜' })).toHaveAttribute('aria-current', 'page');
    const previousLinks = screen.getAllByRole('link', { name: '上一期' });
    for (const link of previousLinks) {
      expect(link).toHaveAttribute('href', '/applause/rankings/weekly/2026-W30');
    }
    expect(screen.queryByRole('link', { name: '下一期' })).toBeNull();
  });

  it('exposes both siblings for a middle period of another kind', () => {
    selectedSegmentsMock.mockReturnValue(['monthly', '2026-06']);

    render(<RankingsBoardChrome latest={latest} periods={periods} />);

    expect(screen.getByText('月榜 · 2026-06')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '月榜' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getAllByRole('link', { name: '下一期' })[0]).toHaveAttribute(
      'href',
      '/applause/rankings/monthly/2026-07',
    );
  });

  it('falls back to the weekly board without siblings outside period routes', () => {
    selectedSegmentsMock.mockReturnValue([]);

    render(<RankingsBoardChrome latest={latest} periods={periods} />);

    expect(screen.getByRole('link', { name: '周榜' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByRole('link', { name: '上一期' })).toBeNull();
    expect(screen.queryByRole('link', { name: '下一期' })).toBeNull();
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

    fireEvent.click(screen.getByRole('button', { name: '选择榜单期次' }));

    expect(await screen.findByRole('link', { name: '2026-W30' })).toHaveAttribute(
      'href',
      '/applause/rankings/weekly/2026-W30',
    );
    expect(screen.getByRole('link', { name: '2026-W31' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    for (const link of screen.getAllByRole('link')) {
      expect(link).toHaveAttribute('data-prefetch', 'false');
    }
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

    fireEvent.click(screen.getByRole('button', { name: '选择榜单期次' }));
    fireEvent.click(await screen.findByRole('button', { name: '年榜' }));

    expect(screen.getByRole('link', { name: /2026/ })).toHaveAttribute(
      'href',
      '/applause/rankings/yearly/2026',
    );
    expect(screen.getByText('进行中')).toBeInTheDocument();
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

    fireEvent.click(screen.getByRole('button', { name: '选择榜单期次' }));

    expect(await screen.findByRole('button', { name: '周榜' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '月榜' })).toBeDisabled();
  });
});

describe('RankingsBoardUnavailable', () => {
  it('renders the unavailable state', () => {
    render(<RankingsBoardUnavailable titleId="test-unavailable" title="周榜 · 2026-W31" />);

    expect(screen.getByText('周榜 · 2026-W31')).toBeInTheDocument();
    expect(screen.getByText('榜单数据暂不可用，请稍后再试。')).toBeInTheDocument();
  });
});
