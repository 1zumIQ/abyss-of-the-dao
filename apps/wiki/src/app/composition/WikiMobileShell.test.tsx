import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { renderToString } from 'react-dom/server';
import { TestNotificationProvider, renderWithNotificationOwner as render } from '@daoyuan/notifications/testing/notification-owner';
import { useState, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MobileShellChrome,
  MobileShellFilterMenuActions,
  MobileShellTopBarBack,
  MobileShellTopBarTool,
} from '@daoyuan/ui/mobile-shell';

import { ModalInteractionProvider } from '@/features/modal/navigation/ModalInteractionProvider';
import { RouteModalCoordinatorStateProvider, useRouteModalActions } from '@/features/modal/navigation/RouteModalCoordinator';
import { WikiMobileShell } from './WikiMobileShell';

const mockUsePathname = vi.hoisted(() => vi.fn(() => '/v52'));
const mockOpenSettings = vi.hoisted(() => vi.fn());
const mockDefaultVersion = vi.hoisted(() => vi.fn(() => 'v52'));
const mockPendingHref = vi.hoisted(() => ({
  current: undefined as string | undefined,
}));

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  usePathname: () => mockUsePathname(),
}); });

vi.mock('@daoyuan/auth/wiki/client', () => ({
  useAuth: () => ({ openSettings: mockOpenSettings }),
}));

vi.mock("@/features/preferences/UserPreferencesProvider", () => ({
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
  return screen.getByRole('navigation', { name: "Mobile navigation" });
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

  it.each(['/v54', '/zh/v54'])('renders public gallery navigation during SSR at %s', (pathname) => {
    mockUsePathname.mockReturnValue(pathname);
    const container = document.createElement('div');
    container.innerHTML = renderToString(
      <LocaleProvider initialLocale="zh">
        <TestNotificationProvider>
          <WikiMobileShell />
        </TestNotificationProvider>
      </LocaleProvider>,
    );

    const navigation = within(container).getByRole('navigation', { name: '移动端导航' });
    const characters = within(navigation).getByRole('link', { name: '人物' });
    expect(characters).toHaveAttribute('aria-current', 'page');
    expect(characters).toHaveAttribute('href', '/v54');
    expect(within(navigation).getByRole('link', { name: '设定集' })).toHaveAttribute('href', '/v54/lore');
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

    act(() => { setClientLocale('zh'); });
    const chineseTabBar = screen.getByRole('navigation', { name: '移动端导航' });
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
    ['/v52/lore', 'Lore'],
    ['/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB', 'Lore'],
    ['/v52/fortunes', 'Fortunes'],
    ['/changelog', 'Changelog'],
    ['/v52/characters/%E6%9E%97%E8%8B%A5%E6%82%A0', 'Characters'],
  ])('marks %s as the %s section', (pathname, tabName) => {
    mockUsePathname.mockReturnValue(pathname);
    render(<WikiMobileShell />);

    expect(within(getTabBar()).getByRole('link', { name: tabName })).toHaveAttribute('aria-current', 'page');
  });

  it('keeps a page tool before search and menu controls', async () => {
    render(
      <WikiMobileShell>
        <MobileShellTopBarTool><button type="button" aria-label="Issues" /></MobileShellTopBarTool>
        <MobileShellChrome
          search={{
            label: 'Search characters',
            value: '',
            onValueChange: vi.fn(),
          }}
        />
      </WikiMobileShell>,
    );

    const leadingAction = await screen.findByRole('button', { name: 'Issues' });
    const searchAction = screen.getByRole('button', { name: 'Search characters' });
    const menuAction = screen.getByRole('button', { name: 'Open filters and settings' });
    expect(leadingAction.compareDocumentPosition(searchAction) & Node.DOCUMENT_POSITION_FOLLOWING)
      .toBeTruthy();
    expect(searchAction.compareDocumentPosition(menuAction) & Node.DOCUMENT_POSITION_FOLLOWING)
      .toBeTruthy();

    const searchButton = screen.getByRole('button', { name: "Search characters" });

    fireEvent.click(searchButton);

    screen.getByRole('searchbox', { name: "Search characters" });
  });

  it('places a page back control ahead of the title and the actions', async () => {
    render(
      <WikiMobileShell>
        <MobileShellTopBarBack><a href="/v52" aria-label="Back to characters" /></MobileShellTopBarBack>
        <MobileShellChrome title="Rankings" />
      </WikiMobileShell>,
    );

    const back = await screen.findByRole('link', { name: 'Back to characters' });
    const title = await screen.findByRole('heading', { level: 1, name: /Rankings/ });
    const menuAction = screen.getByRole('button', { name: 'Open filters and settings' });
    expect(back.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(title.compareDocumentPosition(menuAction) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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

    fireEvent.click(within(filterActions).getByRole('menuitem', { name: "Filters" }));
    await waitFor(() => {
      expect(menuWasOpenWhenFiltersOpened).toHaveBeenCalledWith(false);
    });

    fireEvent.pointerDown(
      screen.getByRole('button', { name: "Open filters and settings" }),
      { button: 0, ctrlKey: false },
    );
    const reopenedFilterActions = screen.getByRole('group', { name: "Filter actions" });
    fireEvent.click(
      within(reopenedFilterActions).getByRole('menuitem', { name: "Reset filters" }),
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

  it.each([
    ['/vws/characters', 'Characters'],
    ['/vws/characters/01a04d3f-43fe-73fc-bd69-390b062cee25', 'Characters'],
    ['/modal/vws/characters/01a04d3f-43fe-73fc-bd69-390b062cee25', 'Characters'],
    ['/vws/lore', 'Lore'],
    ['/vws/lore/01a04d3f-43fe-73fc-bd69-390b062cee25', 'Lore'],
  ])('keeps the chrome and the Workshop source on %s', (pathname, tabName) => {
    mockUsePathname.mockReturnValue(pathname);
    render(<WikiMobileShell />);

    const tabBar = getTabBar();
    expect(within(tabBar).getByRole('link', { name: tabName })).toHaveAttribute('aria-current', 'page');
    expect(within(tabBar).getByRole('link', { name: 'Characters' })).toHaveAttribute('href', '/vws/characters');
    expect(within(tabBar).getByRole('link', { name: /Lore/u })).toHaveAttribute('href', '/vws/lore');
  });

  it('keeps the chrome on the Workshop home, which is in neither section', () => {
    mockUsePathname.mockReturnValue('/vws');
    render(<WikiMobileShell />);

    const tabBar = getTabBar();
    expect(within(tabBar).getByRole('link', { name: 'Characters' })).toHaveAttribute('href', '/vws/characters');
    for (const link of within(tabBar).getAllByRole('link')) expect(link).not.toHaveAttribute('aria-current');
  });

  it.each([
    ['/changelog', '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0', 'Changelog', '/v52'],
    ['/changelog', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0', 'Changelog', '/v52'],
    ['/v53?q=%E6%A2%A6', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0', 'Characters', '/v53'],
    ['/en/vws/lore', '/vws/lore/01a04d3f-43fe-73fc-bd69-390b062cee25', 'Lore', '/vws/characters'],
  ])('names the page a route modal was opened over (%s) while the URL names its target', (background, pathname, tabName, charactersHref) => {
    mockUsePathname.mockReturnValue(pathname);
    function OpenDetail() {
      const { openRouteModal } = useRouteModalActions();
      return (
        <button type="button" onClick={() => openRouteModal({
          targetRoute: { href: pathname as import('next').Route },
          backgroundPath: background as import('next').Route,
          context: {},
          portrait: undefined,
        })}>Open detail</button>
      );
    }
    render(
      <ModalInteractionProvider>
        <RouteModalCoordinatorStateProvider>
          <OpenDetail />
          <WikiMobileShell />
        </RouteModalCoordinatorStateProvider>
      </ModalInteractionProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open detail' }));

    const tabBar = getTabBar();
    expect(within(tabBar).getByRole('link', { name: tabName })).toHaveAttribute('aria-current', 'page');
    expect(within(tabBar).getByRole('link', { name: 'Characters' })).toHaveAttribute('href', charactersHref);
  });

  it('hides the mobile chrome outside the catalog sections', () => {
    mockUsePathname.mockReturnValue('/embed/characters');
    render(<WikiMobileShell />);

    expect(screen.queryByRole('navigation', { name: "Mobile navigation" })).not.toBeInTheDocument();
  });

  it('opens the account settings from the collapse menu footer', () => {
    render(<WikiMobileShell />);

    fireEvent.pointerDown(screen.getByRole('button', { name: "Open filters and settings" }), { button: 0, ctrlKey: false });
    const menu = screen.getByRole('menu');
    fireEvent.click(within(menu).getByRole('menuitem', { name: "Settings" }));

    expect(mockOpenSettings).toHaveBeenCalledTimes(1);
  });
});
