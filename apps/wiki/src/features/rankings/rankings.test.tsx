import { translate } from '@daoyuan/i18n/core';
import { messages as modalCopy } from '@/features/modal/navigation/messages';
import { RouteModalOpeningView } from '@/features/modal/RouteModalOpeningView';
import { TestImageAdapterProvider } from '@/shared/testing/catalog-image-adapter';
import { messages as rankingsCopy } from '@/features/rankings/messages';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { RankingsBoardPresentationEntry } from '@/features/rankings/rankings-presentation';
import { ModalInteractionProvider } from '@/features/modal/navigation/ModalInteractionProvider';
import { RouteModalCoordinatorStateProvider } from '@/features/modal/navigation/RouteModalCoordinator';

import { createBoardPresentation } from './rankings-board-presentation';
import { RankingsBoard } from "./RankingsBoard";
import { RankingsBoardChrome } from "./RankingsBoardChrome";
import { RankingsBoardList } from "./RankingsBoardList";
import { RankingsBoardUnavailable } from "./RankingsBoardUnavailable";
import { RankingsPeriodNav } from "./RankingsPeriodNav";
import { RankingsPodium } from "./RankingsPodium";

const pushMock = vi.hoisted(() => vi.fn());
const prefetchMock = vi.hoisted(() => vi.fn());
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
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation');
  return createNextNavigationMock({
    useRouter: () => ({ push: pushMock, replace: vi.fn(), back: vi.fn(), prefetch: prefetchMock }),
  });
});

// The mobile chrome registers into the app-level MobileShell context, which
// component-level tests do not mount.
vi.mock("./RankingsMobileChrome", () => ({ RankingsMobileChrome: () => null }));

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

describe('opening character details from the rankings', () => {
  const portrait = { url: '/weekly.image.abc0123456.webp', width: 720, height: 1080 };
  const thumbnail = '/weekly-small.webp';

  it.each([1, 4, 8])('keeps the weekly portrait and its loaded thumbnail at rank %i', async (rank) => {
    const name = '公孙清';
    const { tryResolveBoardPresentation } = createBoardPresentation({
      getGalleryCharacters: vi.fn().mockResolvedValue([{
        id: rank,
        portrait: { ...portrait, url: '/default.image.1234567890.webp' },
        weeklyPortraits: { 'WIKI-2026-W33': portrait },
      }]),
    });
    const entries = await tryResolveBoardPresentation({
      period: 'weekly',
      periodId: '2026-W33',
      entries: Array.from({ length: rank }, (_, i) => ({
        characterId: i + 1, name: i + 1 === rank ? name : `c${i}`, count: rank - i,
      })),
    });
    render(
      <TestImageAdapterProvider>
        <ModalInteractionProvider>
          <RouteModalCoordinatorStateProvider>
            <RankingsBoard entries={entries} />
            <RouteModalOpeningView />
          </RouteModalCoordinatorStateProvider>
        </ModalInteractionProvider>
      </TestImageAdapterProvider>,
    );
    const link = screen.getByRole('link', { name: new RegExp(name) });
    // Both the badge and the portrait are already loaded when the reader clicks.
    for (const image of within(link).getAllByAltText(/.*/)) {
      Object.defineProperties(image, {
        complete: { value: true },
        naturalWidth: { value: 128 },
        currentSrc: { value: image.getAttribute('src')?.includes('weekly') ? thumbnail : '/badge.webp' },
      });
    }
    fireEvent.click(link);
    const dialog = screen.getByRole('dialog', {
      name: translate(modalCopy, 'en', 'openingCharacterDetails', { name }),
    });
    const images = within(dialog).getAllByAltText('').map((image) => image.getAttribute('src'));
    expect(images).toContain(thumbnail);
    expect(images).toContain(portrait.url);
  });
});

describe('RankingsPodium', () => {
  const renderPodium = () => render(
    <ModalInteractionProvider>
      <RouteModalCoordinatorStateProvider>
        <RankingsPodium
          entries={[
            entryOf({ rank: 1, name: '甲', count: 9, formattedCount: '9' }),
            entryOf({ rank: 2, name: '乙', count: 5, formattedCount: '5' }),
            entryOf({ rank: 3, name: '丙', count: 3, formattedCount: '3' }),
          ]}
        />
      </RouteModalCoordinatorStateProvider>
    </ModalInteractionProvider>,
  );

  it('prefetches the modal route once the reader points at a character', () => {
    prefetchMock.mockClear();
    renderPodium();
    expect(prefetchMock).not.toHaveBeenCalled();

    fireEvent.mouseEnter(screen.getByRole('link', { name: /甲/ }));

    expect(prefetchMock).toHaveBeenCalledExactlyOnceWith(
      `/modal/v53/characters/${encodeURIComponent('甲')}`,
      { kind: 'full' },
    );
  });

  it('seats the top three with rank badges and character links', () => {
    renderPodium();

    const firstLink = screen.getByRole('link', { name: /甲/ });
    expect(firstLink).toHaveAttribute(
      'href',
      `/v53/characters/${encodeURIComponent('甲')}`,
    );
    fireEvent.click(firstLink);
    expect(pushMock).toHaveBeenCalledWith(
      `/modal/v53/characters/${encodeURIComponent('甲')}`, { scroll: false },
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

    const podium = screen.getByRole('list', { name: 'Top three' });
    expect(within(podium).getAllByRole('link').map((link) => link.textContent)).toEqual([
      expect.stringContaining('甲'),
      expect.stringContaining('乙'),
      expect.stringContaining('丙'),
    ]);
    const standings = screen.getByRole('region', { name: rankingsCopy.en.standings });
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

  it('names the current period in the picker trigger', () => {
    render(
      <RankingsPeriodNav
        active="weekly"
        periods={{ weekly: ['2026-W31'], monthly: [], yearly: [] }}
        currentPeriodId="2026-W31"
      />,
    );

    expect(screen.getByRole('button', { name: /Select period/ })).toHaveTextContent('Week 31, 2026');
  });

  it('renders a disabled kind instead of a dead link when a kind has no periods yet', () => {
    render(
      <RankingsPeriodNav
        active="yearly"
        periods={{ weekly: [], monthly: [], yearly: ['2026'] }}
      />,
    );

    expect(screen.queryByRole('link', { name: 'Weekly' })).toBeNull();
    expect(screen.getByText('Weekly')).toHaveAttribute('aria-disabled', 'true');
  });
});

describe('RankingsBoardChrome', () => {
  const periods = {
    weekly: ['2026-W30', '2026-W31'],
    monthly: ['2026-06', '2026-07'],
    yearly: ['2025', '2026'],
  } as const;

  it('shows the active kind, period and chronological siblings of the board the page shows', () => {
    render(<RankingsBoardChrome period={{ kind: 'weekly', periodId: '2026-W31' }} periods={periods} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Rankings' })).toBeInTheDocument();
    expect(screen.getByText('Final results')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Weekly' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: /Select period/ })).toHaveTextContent('Week 31');
    expect(screen.getByRole('link', { name: 'Previous period' })).toHaveAttribute(
      'href',
      '/applause/rankings/weekly/2026-W30',
    );
    expect(screen.queryByRole('link', { name: 'Next period' })).toBeNull();
  });

  it('exposes both siblings for a middle period of another kind', () => {
    render(<RankingsBoardChrome period={{ kind: 'monthly', periodId: '2026-06' }} periods={periods} />);

    expect(screen.getByRole('link', { name: 'Monthly' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: /Select period/ })).toHaveTextContent('June 2026');
    expect(screen.getByRole('link', { name: 'Next period' })).toHaveAttribute(
      'href',
      '/applause/rankings/monthly/2026-07',
    );
  });

  it('marks the open year as in progress', () => {
    render(<RankingsBoardChrome period={{ kind: 'yearly', periodId: '2026' }} periods={periods} />);

    expect(screen.getByText('In progress')).toBeInTheDocument();
    expect(screen.queryByText('Final results')).toBeNull();
  });

  it('falls back to the weekly board without siblings on a page that shows no board', () => {
    render(<RankingsBoardChrome periods={periods} />);

    expect(screen.getByRole('link', { name: 'Weekly' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByRole('link', { name: 'Previous period' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Next period' })).toBeNull();
  });
});

describe('RankingsPeriodPicker', () => {
  it('picks weeks from a month calendar with archived weeks only', async () => {
    pushMock.mockClear();
    render(
      <RankingsPeriodNav
        active="weekly"
        periods={{ weekly: ['2026-W30', '2026-W31'], monthly: [], yearly: ['2026'] }}
        currentPeriodId="2026-W30"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Select period/ }));

    const calendar = await screen.findByRole('group', { name: 'July 2026' });
    expect(within(calendar).getByRole('button', { name: 'Week 30, 2026' })).toHaveAttribute('aria-current', 'page');
    expect(within(calendar).getByRole('button', { name: 'Week 29, 2026' })).toBeDisabled();

    fireEvent.click(within(calendar).getByRole('button', { name: 'Week 31, 2026' }));
    expect(pushMock).toHaveBeenCalledWith('/applause/rankings/weekly/2026-W31');
  });

  it('offers a shortcut to the latest period', async () => {
    pushMock.mockClear();
    render(
      <RankingsPeriodNav
        active="monthly"
        periods={{ weekly: [], monthly: ['2026-07', '2026-08'], yearly: ['2026'] }}
        currentPeriodId="2026-07"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Select period/ }));

    fireEvent.click(await screen.findByRole('button', { name: /Latest/ }));
    expect(pushMock).toHaveBeenCalledWith('/applause/rankings/monthly/2026-08');
  });

  it('picks months from a year grid', async () => {
    render(
      <RankingsPeriodNav
        active="monthly"
        periods={{ weekly: [], monthly: ['2026-07', '2026-08'], yearly: ['2026'] }}
        currentPeriodId="2026-08"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Select period/ }));

    const grid = await screen.findByRole('group', { name: '2026' });
    expect(within(grid).getByRole('button', { name: 'August 2026' })).toHaveAttribute('aria-current', 'page');
    expect(within(grid).getByRole('button', { name: 'July 2026' })).toBeEnabled();
    expect(within(grid).getByRole('button', { name: 'May 2026' })).toBeDisabled();
  });
});

describe('RankingsBoardUnavailable', () => {
  it('renders the unavailable state', () => {
    render(<RankingsBoardUnavailable titleId="test-unavailable" title="Weekly rankings · 2026-W31" />);

    expect(screen.getByText("Weekly rankings · 2026-W31")).toBeInTheDocument();
    expect(screen.getByText("Rankings unavailable. Try again later.")).toBeInTheDocument();
  });
});
