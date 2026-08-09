import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
      prefetch,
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
        'data-next-link': 'true',
        ...(prefetch === undefined ? {} : { 'data-prefetch': String(prefetch) }),
        ...props,
      }, children),
    ),
    useLinkStatus: () => ({
      pending: React.useContext(LinkHrefContext) === mockPendingHref.current,
    }),
  };
});

function getTabBar(): HTMLElement {
  return screen.getByRole('navigation', { name: 'Wiki 移动端标签导航' });
}

describe('WikiMobileShell', () => {
  beforeEach(() => {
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

  it('renders the five iOS tabs with version-aware wiki links', () => {
    render(<WikiMobileShell />);

    const tabBar = getTabBar();
    expect(within(tabBar).getByRole('link', { name: '人物' })).toHaveAttribute('href', '/v52');
    expect(within(tabBar).getByRole('link', { name: '设定' })).toHaveAttribute('href', '/v52/lore');
    expect(within(tabBar).getByRole('link', { name: '气运' })).toHaveAttribute('href', '/v52/fortunes');
    expect(within(tabBar).getByRole('link', { name: '变更' })).toHaveAttribute('href', '/changelog');
    expect(within(tabBar).getByRole('link', { name: '工坊' })).toHaveAttribute('href', '/workshop');

    expect(within(tabBar).getByRole('link', { name: '人物' })).toHaveAttribute('aria-current', 'page');
    expect(within(tabBar).getByRole('link', { name: '设定' })).not.toHaveAttribute('aria-current');

    for (const name of ['人物', '设定', '气运', '变更']) {
      const link = within(tabBar).getByRole('link', { name });
      expect(link).toHaveAttribute('data-next-link', 'true');
      expect(link).toHaveAttribute('data-prefetch', 'false');
    }
    expect(within(tabBar).getByRole('link', { name: '工坊' }))
      .not.toHaveAttribute('data-next-link');
  });

  it('marks the pending target while aria-current remains on the committed route', () => {
    mockPendingHref.current = '/v52/lore';
    render(<WikiMobileShell />);

    const tabBar = getTabBar();
    const committedLink = within(tabBar).getByRole('link', { name: '人物' });
    const pendingLink = within(tabBar).getByRole('link', { name: /设定/u });

    expect(committedLink).toHaveAttribute('aria-current', 'page');
    expect(pendingLink).not.toHaveAttribute('aria-current');
    expect(committedLink.querySelector(
      '.c-wiki-main-navigation-link__pending-marker',
    )).not.toHaveAttribute('data-pending');
    expect(pendingLink.querySelector(
      '.c-wiki-main-navigation-link__pending-marker',
    )).toHaveAttribute('data-pending', 'true');
    expect(pendingLink).toHaveAttribute('aria-busy', 'true');
  });

  it.each([
    ['/v52/lore', '设定', '设定集'],
    ['/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB', '设定', '设定集'],
    ['/v52/fortunes', '气运', '气运库'],
    ['/changelog', '变更', '更新日志'],
    ['/v52/characters/%E6%9E%97%E8%8B%A5%E6%82%A0', '人物', '人物小全'],
  ])('marks %s as the %s section with title %s', (pathname, tabName, title) => {
    mockUsePathname.mockReturnValue(pathname);
    render(<WikiMobileShell />);

    expect(within(getTabBar()).getByRole('link', { name: tabName })).toHaveAttribute('aria-current', 'page');
    const topbarTitle = document.querySelector('.c-mobile-topbar__title');
    expect(topbarTitle?.textContent).toBe(`道渊 WIKI${title}`);
    expect(topbarTitle?.querySelector('.c-mobile-shell-title__brand')).toHaveTextContent('道渊 WIKI');
    expect(topbarTitle?.querySelector('.c-mobile-shell-title__page')).toHaveTextContent(title);
  });

  it('keeps registered leading actions before search and menu controls', () => {
    render(
      <WikiMobileShell>
        <MobileShellChrome
          leadingActions={<button type="button" aria-label="返回顶部" />}
          search={{
            label: '搜索人物',
            value: '',
            onValueChange: vi.fn(),
          }}
        />
      </WikiMobileShell>,
    );

    const actions = document.querySelector('.c-mobile-topbar__actions');
    expect(actions).not.toBeNull();
    expect(within(actions as HTMLElement).getAllByRole('button').map((button) => (
      button.getAttribute('aria-label')
    ))).toEqual(['返回顶部', '搜索人物', '打开筛选与设置菜单']);

    const searchButton = screen.getByRole('button', { name: '搜索人物' });
    const searchActionSlot = searchButton.closest('.c-mobile-topbar__search-action-slot');
    expect(searchActionSlot).not.toBeNull();

    fireEvent.click(searchButton);

    const search = screen.getByRole('searchbox', { name: '搜索人物' });
    expect(screen.getByRole('button', { name: '取消' }).closest('.c-mobile-topbar__search-action-slot'))
      .toBe(searchActionSlot);
    expect(search.closest('.c-mobile-topbar__search')?.nextElementSibling).toBe(actions);
    expect(within(actions as HTMLElement).getAllByRole('button')[0]).toHaveAccessibleName('返回顶部');
  });

  it('keeps IME composition local and commits the completed value once', () => {
    const onValueChange = vi.fn();

    function SearchHarness() {
      const [value, setValue] = useState('');

      return (
        <WikiMobileShell>
          <MobileShellChrome
            search={{
              label: '搜索设定',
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
    fireEvent.click(screen.getByRole('button', { name: '搜索设定' }));

    const searchInput = screen.getByRole('searchbox', { name: '搜索设定' });
    fireEvent.compositionStart(searchInput);
    fireEvent.change(searchInput, { target: { value: 'l' } });
    fireEvent.change(searchInput, { target: { value: 'lin' } });
    fireEvent.change(searchInput, { target: { value: '林' } });

    expect(searchInput).toHaveValue('林');
    expect(searchInput).toHaveFocus();
    expect(onValueChange).not.toHaveBeenCalled();
    expect(screen.getByRole('searchbox', { name: '搜索设定' })).toBe(searchInput);

    fireEvent.compositionEnd(searchInput);
    fireEvent.change(searchInput, { target: { value: '林' } });

    expect(onValueChange).toHaveBeenCalledOnce();
    expect(onValueChange).toHaveBeenLastCalledWith('林');
    expect(screen.getByRole('searchbox', { name: '搜索设定' })).toBe(searchInput);
  });

  it('shows the shared scroll action only after leaving the page top', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    mockUsePathname.mockReturnValue('/v52/lore');
    render(<WikiMobileShell />);

    expect(screen.queryByRole('button', { name: '返回顶部' })).not.toBeInTheDocument();

    window.scrollY = 80;
    fireEvent.scroll(window);

    const action = await screen.findByRole('button', { name: '返回顶部' });
    expect(action).toHaveClass('c-mobile-topbar__action', 'c-mobile-topbar__scroll-top');
    fireEvent.click(action);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });

    window.scrollY = 0;
    fireEvent.scroll(window);
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: '返回顶部' })).not.toBeInTheDocument();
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
            label: '页面筛选',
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
      screen.getByRole('button', { name: '打开筛选与设置菜单' }),
      { button: 0, ctrlKey: false },
    );
    const filterActions = screen.getByRole('group', { name: '筛选操作' });
    expect(within(filterActions).getByRole('button', { name: '筛选' }))
      .toHaveClass('c-mobile-menu__filter-trigger');
    expect(within(filterActions).getByRole('button', { name: '重置筛选' }))
      .toHaveClass('c-mobile-menu__filter-reset');

    fireEvent.click(within(filterActions).getByRole('button', { name: '筛选' }));
    await waitFor(() => {
      expect(menuWasOpenWhenFiltersOpened).toHaveBeenCalledWith(false);
    });

    fireEvent.pointerDown(
      screen.getByRole('button', { name: '打开筛选与设置菜单' }),
      { button: 0, ctrlKey: false },
    );
    const reopenedFilterActions = screen.getByRole('group', { name: '筛选操作' });
    fireEvent.click(
      within(reopenedFilterActions).getByRole('button', { name: '重置筛选' }),
    );
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it('falls back to the preferred default version off-version routes', () => {
    mockUsePathname.mockReturnValue('/');
    mockDefaultVersion.mockReturnValue('v51');
    render(<WikiMobileShell />);

    const tabBar = getTabBar();
    expect(within(tabBar).getByRole('link', { name: '人物' })).toHaveAttribute('href', '/v51');
    expect(within(tabBar).getByRole('link', { name: '设定' })).toHaveAttribute('href', '/v51/lore');
    expect(within(tabBar).getByRole('link', { name: '气运' })).toHaveAttribute('href', '/v51/fortunes');
  });

  it('keeps the chrome on intercepted modal routes', () => {
    mockUsePathname.mockReturnValue('/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    render(<WikiMobileShell />);

    const tabBar = getTabBar();
    expect(within(tabBar).getByRole('link', { name: '人物' })).toHaveAttribute('aria-current', 'page');
    expect(within(tabBar).getByRole('link', { name: '人物' })).toHaveAttribute('href', '/v51');
    expect(document.querySelector('.c-mobile-topbar')).not.toBeNull();
  });

  it('hides the mobile chrome outside the catalog sections', () => {
    mockUsePathname.mockReturnValue('/embed/characters');
    render(<WikiMobileShell />);

    expect(screen.queryByRole('navigation', { name: 'Wiki 移动端标签导航' })).not.toBeInTheDocument();
    expect(document.querySelector('.c-mobile-topbar')).toBeNull();
  });

  it('opens the account settings from the collapse menu footer', () => {
    render(<WikiMobileShell />);

    fireEvent.pointerDown(screen.getByRole('button', { name: '打开筛选与设置菜单' }), { button: 0, ctrlKey: false });
    const menu = screen.getByRole('menu');
    fireEvent.click(within(menu).getByRole('menuitem', { name: '设置' }));

    expect(mockOpenSettings).toHaveBeenCalledTimes(1);
  });
});
