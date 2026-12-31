import { stubNavigationHistory } from '@daoyuan/config/testing/next-navigation';
import { chromeMessages } from '@/app/composition/chrome-messages';
import { UserPreferencesProvider } from '@/features/preferences/UserPreferencesProvider';
import { RankingsMobileChrome } from '@/features/rankings/RankingsMobileChrome';
import { messages as rankingsMessages } from '@/features/rankings/messages';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { renderWithNotificationOwner as render } from '@daoyuan/notifications/testing/notification-owner';
import type { ReactNode } from 'react';

import { RankingsSearchMode, RankingsVersionControl } from './RankingsHeaderControls';
import { WikiMobileShell } from './WikiMobileShell';
import { WikiRouteHeader } from './WikiRouteHeader';

const mockUsePathname = vi.fn(() => '/v51');

vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation');
  return createNextNavigationMock({
    usePathname: () => mockUsePathname(),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
    useSearchParams: () => new URLSearchParams(),
  });
});

vi.mock('next/link', async () => {
  const React = await vi.importActual<typeof import('react')>('react');
  return {
    __esModule: true,
    default: ({ href, prefetch: _prefetch, children, ...props }: { href: string; prefetch?: boolean | null; children?: ReactNode }) =>
      React.createElement('a', { href, ...props }, children),
    useLinkStatus: () => ({ pending: false }),
  };
});

function renderRankingsHeader() {
  mockUsePathname.mockReturnValue('/applause/rankings/weekly/2026-W46');
  render(<WikiRouteHeader version="v51" section="rankings" versionControl={<RankingsVersionControl />} searchLead={<RankingsSearchMode />} />);
}

function topbar(): HTMLElement {
  return screen.getByRole('banner');
}

describe('WikiRouteHeader leading slot and rankings view', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    { section: 'changelog' as const, pathname: '/changelog' },
    { section: 'character' as const, pathname: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0' },
  ])('fills the empty leading slot of $section with Home, the character catalog', ({ section, pathname }) => {
    mockUsePathname.mockReturnValue(pathname);
    render(<WikiRouteHeader version="v51" section={section} />);

    const home = within(topbar()).getByRole('link', { name: 'Back to WIKI home' });
    expect(home).toHaveAttribute('href', '/v51');
    expect(within(topbar()).queryByRole('link', { name: 'Rankings' })).not.toBeInTheDocument();
  });

  it('keeps the character and lore menu links inside the current Workshop catalog', () => {
    mockUsePathname.mockReturnValue('/vws/characters/01a04d3f-43fe-73fc-bd69-390b062cee25');
    render(<WikiRouteHeader section="character" breadcrumbs={[{ label: 'Workshop characters' }, { label: '林若悠' }]} />);
    const header = within(topbar());
    expect(header.getByRole('link', { name: 'Back to WIKI home' })).toBeInTheDocument();
    fireEvent.click(header.getByRole('button', { name: /Switch section/ }));
    expect(screen.getByRole('link', { name: 'Characters', current: 'page' })).toHaveAttribute('href', '/vws/characters');
    expect(screen.getByRole('link', { name: 'Lore' })).toHaveAttribute('href', '/vws/lore');
  });

  it('leaves the leading slot to the sidebar toggle where a directory has one', () => {
    mockUsePathname.mockReturnValue('/v51/lore');
    render(<WikiRouteHeader version="v51" section="lore" />);
    expect(within(topbar()).getByRole('button', { name: 'Collapse sidebar' })).toBeInTheDocument();
    expect(within(topbar()).queryByRole('link', { name: 'Back to WIKI home' })).not.toBeInTheDocument();
  });

  it('keeps the gallery bar in the rankings view: Back, the section menu and the trophy on', () => {
    renderRankingsHeader();

    expect(within(topbar()).getByRole('link', { name: 'Back to characters' })).toHaveAttribute('href', '/v51');
    expect(within(topbar()).queryByRole('link', { name: 'Back to WIKI home' })).not.toBeInTheDocument();

    const trophy = within(topbar()).getByRole('link', { name: 'Rankings' });
    expect(trophy).toHaveAttribute('aria-current', 'page');
    expect(trophy).toHaveAttribute('href', '/v51');
    expect(trophy).toHaveAttribute('title', 'Back to characters');

    // The gallery's bar: its brand, section menu, version and search mode.
    expect(within(topbar()).getByRole('link', { name: chromeMessages.en.daoyuan + 'WIKI' })).toBeInTheDocument();
    expect(within(topbar()).getByRole('search')).toContainElement(within(topbar()).getByRole('button', { name: /Keywords/ }));
    expect(within(topbar()).getByRole('searchbox', { name: 'Search characters' })).toHaveAttribute('placeholder', 'Search characters');

    fireEvent.click(within(topbar()).getByRole('button', { name: 'Switch section: Character list' }));
    expect(screen.getByRole('link', { name: 'Character list', current: 'page' })).toHaveAttribute('href', '/v51');
    expect(screen.getAllByRole('link', { name: 'Rankings' })).toEqual([trophy]);
  });

  it.each([
    ['Back', chromeMessages.zh.returnToCharacters],
    ['trophy', chromeMessages.zh.rankings],
    ['mobile Back', rankingsMessages.zh.returnToCharacterCatalog],
  ])('returns from rankings via %s to the sorted gallery of the selected version', async (control, name) => {
    const board = '/zh/applause/rankings/weekly/2026-W46';
    mockUsePathname.mockReturnValue(board);
    const go = stubNavigationHistory(['/zh/v51?sort=ranked&q=lan', '/zh/v52?sort=legacy', board]);
    render(
      <LocaleProvider initialLocale="zh" localizesLinks>
        <UserPreferencesProvider initialVersion="v51">
          {control === 'mobile Back' ? (
            <WikiMobileShell>
              <RankingsMobileChrome periods={{ weekly: ['2026-W46'], monthly: [], yearly: [] }} />
            </WikiMobileShell>
          ) : <WikiRouteHeader section="rankings" version="v52" />}
        </UserPreferencesProvider>
      </LocaleProvider>,
    );

    fireEvent.click(await screen.findByRole('link', { name }));
    expect(go).toHaveBeenCalledWith(-2);
  });

  it('searches the gallery at the address of the language being read', () => {
    render(
      <LocaleProvider initialLocale="zh" localizesLinks>
        <WikiRouteHeader section="changelog" version="v52" />
      </LocaleProvider>,
    );
    expect(within(topbar()).getByRole('search')).toHaveAttribute('action', '/zh/v52');
  });

  it('submits the search mode chosen in the rankings view', () => {
    renderRankingsHeader();
    const search = within(topbar()).getByRole<HTMLFormElement>('search');
    expect(new FormData(search).has('searchMode')).toBe(false);

    fireEvent.click(within(search).getByRole('button', { name: /Keywords/ }));
    expect(new FormData(search).get('searchMode')).toBe('fulltext');
  });
});
