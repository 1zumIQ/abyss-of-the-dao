import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { renderWithNotificationOwner as render } from '@/tooling/testing/notification-provider';
import { useState, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MobileShellChrome,
  MobileShellFilterMenuActions,
} from '@daoyuan/ui/mobile-shell';

import { WikiMobileShell } from './WikiMobileShell';

const mockUsePathname = vi.hoisted(() => vi.fn(() => '/v52'));
const mockOpenSettings = vi.hoisted(() => vi.fn());
const mockDefaultVersion = vi.hoisted(() => vi.fn(() => 'v52'));
const mockPendingHref = vi.hoisted(() => ({
  current: undefined as string | undefined,
}));

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@/tooling/testing/mock-next-navigation'); return createNextNavigationMock({
  usePathname: () => mockUsePathname(),
}); });

vi.mock('@/modules/auth/client/AuthProvider', () => ({
  useAuth: () => ({ openSettings: mockOpenSettings }),
}));

vi.mock('@/modules/catalog/preferences/client/UserPreferencesProvider', () => ({
  useUserPreferences: () => ({ defaultVersion: mockDefaultVersion() }),
}));

vi.mock('next/link', async () => {
  const React = await vi.importActual<typeof import('react')>('react');
  const LinkHrefContext = React.createContext<string | undefined>(undefined);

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
    }) => React.createElement(
      LinkHrefContext.Provider,
      { value: href },
      React.createElement('a', {
        href,
            ...props,
      }, children),
    ),
    useLinkStatus: () => ({
      pending: React.useContext(LinkHrefContext) === mockPendingHref.current,
    }),
  };
});

function getTabBar(): HTMLElement {
  return screen.getByRole('navigation', { name: "Daoyuan Wiki mobile navigation" });
}

describe('WikiMobileShell', () => {
  beforeEach(() => {
    setClientLocale('en');
    mockUsePathname.mockReturnValue('/v52');
    mockDefaultVersion.mockReturnValue('v52');
    mockPendingHref.current = undefined;
    mockOpenSettings.mockClear();
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      value: 0,
      writable: true,
    });
  });

  it('localizes the brand and section tabs while retaining navigation destinations', () => {
    render(<LocaleProvider><WikiMobileShell /></LocaleProvider>);

    const tabBar = getTabBar();
    expect(within(tabBar).getAllByRole('link')).toHaveLength(4);
    expect(within(tabBar).queryByRole('link', { name: "Workshop" })).not.toBeInTheDocument();
    expect(within(tabBar).getByRole('link', { name: "Characters" })).toHaveAttribute('href', '/v52');
    expect(within(tabBar).getByRole('link', { name: "Lore" })).toHaveAttribute('href', '/v52/lore');
    expect(within(tabBar).getByRole('link', { name: 'Fortunes' })).toHaveAttribute('href', '/v52/fortunes');
    expect(within(tabBar).getByRole('link', { name: 'Changelog' })).toHaveAttribute('href', '/changelog');
    expect(screen.getByRole('link', { name: "Workshop" })).toHaveAttribute('href', '/workshop');

    expect(within(tabBar).getByRole('link', { name: "Characters" })).toHaveAttribute('aria-current', 'page');
    expect(within(tabBar).getByRole('link', { name: "Lore" })).not.toHaveAttribute('aria-current');

    expect(screen.getByRole('heading', { name: 'Daoyuan WIKICharacters' })).toBeInTheDocument();
    act(() => { setClientLocale('zh'); });
    expect(screen.getByRole('heading', { name: '道渊 WIKI人物' })).toBeInTheDocument();
    const chineseTabBar = screen.getByRole('navigation', { name: '道渊 WIKI 移动端标签导航' });
    expect(within(chineseTabBar).getByRole('link', { name: '人物' })).toHaveAttribute('href', '/v52');
    expect(screen.getByRole('link', { name: '工坊' })).toHaveAttribute('href', '/workshop');
  });

  it('marks the pending target while aria-current remains on the committed route', () => {
    mockPendingHref.current = '/v52/lore';
    render(<WikiMobileShell />);

    const tabBar = getTabBar();
    const committedLink = within(tabBar).getByRole('link', { name: "Characters" });
    const pendingLink = within(tabBar).getByRole('link', { name: /Lore/u });

    expect(committedLink).toHaveAttribute('aria-current', 'page');
    expect(pendingLink).not.toHaveAttribute('aria-current');
    expect(pendingLink).toHaveAttribute('aria-busy', 'true');
  });

  it.each([
    ['/v52/lore', 'Lore', 'Lore'],
    ['/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB', 'Lore', 'Lore'],
    ['/v52/fortunes', 'Fortunes', 'Fortunes'],
    ['/changelog', 'Changelog', 'Changelog'],
    ['/v52/characters/%E6%9E%97%E8%8B%A5%E6%82%A0', 'Characters', 'Characters'],
  ])('marks %s as the %s section with title %s', (pathname, tabName, title) => {
    mockUsePathname.mockReturnValue(pathname);
    render(<WikiMobileShell />);

    expect(within(getTabBar()).getByRole('link', { name: tabName })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { name: `Daoyuan WIKI${title}` })).toBeInTheDocument();
  });

  it('keeps registered leading actions before search and menu controls', () => {
    render(
      <WikiMobileShell>
        <MobileShellChrome
          leadingActions={<button type="button" aria-label="Back to top" />}
          search={{
            label: 'Search characters',
            value: '',
            onValueChange: vi.fn(),
          }}
        />
      </WikiMobileShell>,
    );

    const actions = document.querySelector('.c-mobile-topbar__actions');
    expect(within(actions as HTMLElement).getAllByRole('button').map((button) => (
      button.getAttribute('aria-label')
    ))).toEqual(["Notifications", "Back to top", "Search characters", "Open filters and settings"]);

    const searchButton = screen.getByRole('button', { name: "Search characters" });

    fireEvent.click(searchButton);

    screen.getByRole('searchbox', { name: "Search characters" });
  });

  it('keeps IME composition local and commits the completed value once', () => {
    const onValueChange = vi.fn();

    function SearchHarness() {
      const [value, setValue] = useState('');

      return (
        <WikiMobileShell>
          <MobileShellChrome
            search={{
              label: 'Search lore',
              value,
              onValueChange: (nextValue) => {
                onValueChange(nextValue);
                setValue(nextValue);
              },
            }}
          />
        </WikiMobileShell>
      );
    }

    render(<SearchHarness />);
    fireEvent.click(screen.getByRole('button', { name: "Search lore" }));

    const searchInput = screen.getByRole('searchbox', { name: "Search lore" });
    fireEvent.compositionStart(searchInput);
    fireEvent.change(searchInput, { target: { value: 'l' } });
    fireEvent.change(searchInput, { target: { value: 'lin' } });
    fireEvent.change(searchInput, { target: { value: '林' } });

    expect(searchInput).toHaveValue('林');
    expect(searchInput).toHaveFocus();
    expect(onValueChange).not.toHaveBeenCalled();

    fireEvent.compositionEnd(searchInput);
    fireEvent.change(searchInput, { target: { value: '林' } });

    expect(onValueChange).toHaveBeenCalledOnce();
    expect(onValueChange).toHaveBeenLastCalledWith('林');
  });

  it('shows the shared scroll action only after leaving the page top', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    mockUsePathname.mockReturnValue('/v52/lore');
    render(<WikiMobileShell />);

    expect(screen.queryByRole('button', { name: "Back to top" })).not.toBeInTheDocument();

    window.scrollY = 80;
    fireEvent.scroll(window);

    const action = await screen.findByRole('button', { name: "Back to top" });
    fireEvent.click(action);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });

    window.scrollY = 0;
    fireEvent.scroll(window);
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: "Back to top" })).not.toBeInTheDocument();
    });
    scrollTo.mockRestore();
  });

  it('closes the shared menu before handing off to a filter overlay', async () => {
    const menuWasOpenWhenFiltersOpened = vi.fn();
    const onReset = vi.fn();
    render(
      <WikiMobileShell>
        <MobileShellChrome
          menu={{
            label: '页面Filters',
            items: [{
              kind: 'custom',
              key: 'filter-actions',
              content: (
                <MobileShellFilterMenuActions
                  onOpenFilters={() => {
                    menuWasOpenWhenFiltersOpened(
                      screen.queryByRole('menu') !== null,
                    );
                  }}
                  onResetFilters={onReset}
                />
              ),
            }],
          }}
        />
      </WikiMobileShell>,
    );

    fireEvent.pointerDown(
      screen.getByRole('button', { name: "Open filters and settings" }),
      { button: 0, ctrlKey: false },
    );
    const filterActions = screen.getByRole('group', { name: "Filter actions" });

    fireEvent.click(within(filterActions).getByRole('button', { name: "Filters" }));
    await waitFor(() => {
      expect(menuWasOpenWhenFiltersOpened).toHaveBeenCalledWith(false);
    });

    fireEvent.pointerDown(
      screen.getByRole('button', { name: "Open filters and settings" }),
      { button: 0, ctrlKey: false },
    );
    const reopenedFilterActions = screen.getByRole('group', { name: "Filter actions" });
    fireEvent.click(
      within(reopenedFilterActions).getByRole('button', { name: "Reset filters" }),
    );
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it('falls back to the preferred default version off-version routes', () => {
    mockUsePathname.mockReturnValue('/');
    mockDefaultVersion.mockReturnValue('v51');
    render(<WikiMobileShell />);

    const tabBar = getTabBar();
    expect(within(tabBar).getByRole('link', { name: "Characters" })).toHaveAttribute('href', '/v51');
    expect(within(tabBar).getByRole('link', { name: "Lore" })).toHaveAttribute('href', '/v51/lore');
    expect(within(tabBar).getByRole('link', { name: 'Fortunes' })).toHaveAttribute('href', '/v51/fortunes');
  });

  it('keeps the chrome on intercepted modal routes', () => {
    mockUsePathname.mockReturnValue('/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    render(<WikiMobileShell />);

    const tabBar = getTabBar();
    expect(within(tabBar).getByRole('link', { name: "Characters" })).toHaveAttribute('aria-current', 'page');
    expect(within(tabBar).getByRole('link', { name: "Characters" })).toHaveAttribute('href', '/v51');
  });

  it('hides the mobile chrome outside the catalog sections', () => {
    mockUsePathname.mockReturnValue('/embed/characters');
    render(<WikiMobileShell />);

    expect(screen.queryByRole('navigation', { name: "Daoyuan Wiki mobile navigation" })).not.toBeInTheDocument();
  });

  it('opens the account settings from the collapse menu footer', () => {
    render(<WikiMobileShell />);

    fireEvent.pointerDown(screen.getByRole('button', { name: "Open filters and settings" }), { button: 0, ctrlKey: false });
    const menu = screen.getByRole('menu');
    fireEvent.click(within(menu).getByRole('menuitem', { name: "Settings" }));

    expect(mockOpenSettings).toHaveBeenCalledTimes(1);
  });
});
