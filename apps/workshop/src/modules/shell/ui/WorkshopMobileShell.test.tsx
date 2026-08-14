/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MobileShellChrome } from '@daoyuan/ui/mobile-shell';

import { WorkshopMobileShell } from './WorkshopMobileShell';

const mockUsePathname = vi.hoisted(() => vi.fn(() => '/workshop'));
const mockEmbedMode = vi.hoisted(() => vi.fn(() => 'independent'));
const mockOpenSettings = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  usePathname: () => mockUsePathname(),
}));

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
      'data-next-link': 'true',
      ...(prefetch === undefined ? {} : { 'data-prefetch': String(prefetch) }),
      ...props,
    }, children),
    useLinkStatus: () => ({ pending: false }),
  };
});

vi.mock('./useWorkshopEmbedMode', () => ({
  useWorkshopEmbedMode: () => mockEmbedMode(),
}));

vi.mock('./useWorkshopBrowserAuth', () => ({
  useWorkshopBrowserAuth: () => ({ openSettings: mockOpenSettings }),
}));

function getTabBar(): HTMLElement {
  return screen.getByRole('navigation', { name: 'Workshop 标签导航' });
}

describe('WorkshopMobileShell', () => {
  beforeEach(() => {
    mockUsePathname.mockReturnValue('/workshop');
    mockEmbedMode.mockReturnValue('independent');
    mockOpenSettings.mockClear();
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      value: 0,
      writable: true,
    });
  });

  it('renders the five iOS tabs with the directory active on /workshop', () => {
    render(<WorkshopMobileShell />);

    const tabBar = getTabBar();
    expect(within(tabBar).getByRole('link', { name: '目录' })).toHaveAttribute('href', '/workshop');
    expect(within(tabBar).getByRole('link', { name: '本地配置' })).toHaveAttribute('href', '/workshop/configurations');
    expect(within(tabBar).getByRole('link', { name: '创作' })).toHaveAttribute('href', '/workshop/dashboard');
    expect(within(tabBar).getByRole('link', { name: '管理' })).toHaveAttribute('href', '/workshop/admin/packages');
    expect(within(tabBar).getByRole('link', { name: 'WIKI' })).toHaveAttribute('href', '/');
    expect([
      ...tabBar.querySelectorAll('.c-mobile-tabbar__item-label'),
    ].map((label) => label.textContent)).toEqual([
      '目录',
      '设置',
      '创作',
      '管理',
      'WIKI',
    ]);

    expect(within(tabBar).getByRole('link', { name: '目录' })).toHaveAttribute('aria-current', 'page');
    expect(document.querySelector('.c-mobile-topbar__title')?.textContent)
      .toBe('道渊工坊公开目录');
    expect(document.querySelector('.c-mobile-shell-title__brand'))
      .toHaveTextContent('道渊工坊');
    expect(document.querySelector('.c-mobile-shell-title__page'))
      .toHaveTextContent('公开目录');
    expect(screen.getByRole('heading', {
      level: 1,
      name: '道渊工坊公开目录',
    })).toBeInTheDocument();
    expect(document.querySelector('.c-mobile-topbar__subtitle')).toBeNull();
  });

  it('exposes the shared light-mode toggle in the shell menu footer', () => {
    render(<WorkshopMobileShell />);

    const menuTrigger = screen.getByRole('button', {
      name: '打开筛选与设置菜单',
    });
    fireEvent.pointerDown(menuTrigger, { button: 0, ctrlKey: false });
    const menu = screen.getByRole('menu');
    const themeItem = within(menu).getByRole('menuitemcheckbox', {
      name: '亮色模式',
    });
    expect(themeItem).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: '账户设置' }))
      .toBeInTheDocument();

    fireEvent.click(themeItem);
    fireEvent.keyDown(menu, { key: 'Escape' });
    expect(within(menu).queryByRole('menuitemcheckbox')).not.toBeInTheDocument();
  });

  it('prefetches the full tab target only while it has intent', () => {
    render(<WorkshopMobileShell />);

    const tabBar = getTabBar();
    const catalogTab = within(tabBar).getByRole('link', {
      name: '目录',
    });
    const configurationsTab = within(tabBar).getByRole('link', {
      name: '本地配置',
    });
    const dashboardTab = within(tabBar).getByRole('link', {
      name: '创作',
    });
    const administrationTab = within(tabBar).getByRole('link', {
      name: '管理',
    });

    expect(catalogTab).toHaveAttribute('data-prefetch', 'false');
    expect(configurationsTab).toHaveAttribute('data-prefetch', 'false');
    expect(dashboardTab).toHaveAttribute('data-prefetch', 'false');
    expect(administrationTab).toHaveAttribute('data-prefetch', 'false');

    fireEvent.mouseEnter(catalogTab);
    expect(catalogTab).toHaveAttribute('data-prefetch', 'true');
    fireEvent.mouseLeave(catalogTab);
    expect(catalogTab).toHaveAttribute('data-prefetch', 'false');

    fireEvent.mouseEnter(configurationsTab);
    expect(configurationsTab).toHaveAttribute('data-prefetch', 'true');
    expect(dashboardTab).toHaveAttribute('data-prefetch', 'false');
    expect(administrationTab).toHaveAttribute('data-prefetch', 'false');
    fireEvent.mouseLeave(configurationsTab);
    expect(configurationsTab).toHaveAttribute('data-prefetch', 'false');

    fireEvent.mouseEnter(dashboardTab);
    fireEvent.focus(dashboardTab);
    fireEvent.touchStart(dashboardTab);
    expect(dashboardTab).toHaveAttribute('data-prefetch', 'false');

    fireEvent.mouseEnter(administrationTab);
    fireEvent.focus(administrationTab);
    fireEvent.touchStart(administrationTab);
    expect(administrationTab).toHaveAttribute('data-prefetch', 'false');
  });

  it.each([
    ['/workshop/packages/example', '目录', '公开目录'],
    ['/workshop/configurations', '本地配置', '本地配置预览'],
    ['/workshop/dashboard', '创作', '创作中心'],
    ['/workshop/create', '创作', '创作中心'],
    ['/workshop/admin/packages', '管理', '管理中心'],
    ['/workshop/review', '管理', '管理中心'],
  ])('marks %s as the %s tab with title %s', (pathname, tabName, title) => {
    mockUsePathname.mockReturnValue(pathname);
    render(<WorkshopMobileShell />);

    expect(within(getTabBar()).getByRole('link', { name: tabName })).toHaveAttribute('aria-current', 'page');
    expect(document.querySelector('.c-mobile-topbar__title')?.textContent)
      .toBe(`道渊工坊${title}`);
  });

  it('opens administration in a new window and hides WIKI in embed mode', () => {
    mockEmbedMode.mockReturnValue('embed');
    render(<WorkshopMobileShell />);

    const tabBar = getTabBar();
    expect(within(tabBar).queryByRole('link', { name: 'WIKI' })).not.toBeInTheDocument();
    const administrationLink = within(tabBar).getByRole('link', {
      name: '管理（在新窗口打开）',
    });
    expect(administrationLink).toHaveAttribute('target', '_blank');
    expect(administrationLink).toHaveAttribute('rel', 'noopener noreferrer');
    expect(administrationLink).not.toHaveAttribute('data-next-link');
  });

  it('keeps the shared mobile chrome on draft editor routes', () => {
    mockUsePathname.mockReturnValue('/workshop/drafts/draft-1/basic');
    render(<WorkshopMobileShell />);

    expect(within(getTabBar()).getByRole('link', { name: '创作' }))
      .toHaveAttribute('aria-current', 'page');
    expect(document.querySelector('.c-mobile-topbar')).not.toBeNull();
    expect(document.querySelector('.c-mobile-topbar__title')?.textContent)
      .toBe('道渊工坊创作中心');
  });

  it('opens the account settings from the collapse menu footer', () => {
    render(<WorkshopMobileShell />);

    const menuTrigger = screen.getByRole('button', {
      name: '打开筛选与设置菜单',
    });
    fireEvent.pointerDown(menuTrigger, { button: 0, ctrlKey: false });
    const menu = screen.getByRole('menu');
    fireEvent.click(within(menu).getByRole('menuitem', { name: '账户设置' }));

    expect(mockOpenSettings).toHaveBeenCalledTimes(1);
    expect(mockOpenSettings.mock.calls[0]?.[1]).toBe(menuTrigger);
  });

  it('keeps the collapse menu trigger stable while search is open', () => {
    render(
      <WorkshopMobileShell>
        <MobileShellChrome
          search={{
            label: '搜索公开内容',
            value: '',
            onValueChange: vi.fn(),
          }}
        />
      </WorkshopMobileShell>,
    );

    const menuTrigger = screen.getByRole('button', { name: '打开筛选与设置菜单' });
    fireEvent.click(screen.getByRole('button', { name: '搜索公开内容' }));

    expect(screen.getByRole('search')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '取消' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '打开筛选与设置菜单' })).toBe(menuTrigger);
  });

  it('hides scroll-to-top while search is open and restores focus when search closes', async () => {
    render(
      <WorkshopMobileShell>
        <MobileShellChrome
          search={{
            label: '搜索公开内容',
            value: '',
            onValueChange: vi.fn(),
          }}
        />
      </WorkshopMobileShell>,
    );

    window.scrollY = 80;
    fireEvent.scroll(window);
    expect(await screen.findByRole('button', { name: '返回顶部' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '搜索公开内容' }));
    expect(screen.getByRole('searchbox', { name: '搜索公开内容' })).toHaveFocus();
    expect(screen.queryByRole('button', { name: '返回顶部' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(screen.getByRole('button', { name: '搜索公开内容' })).toHaveFocus();
    expect(await screen.findByRole('button', { name: '返回顶部' })).toBeInTheDocument();
  });

  it.each(['Escape', '取消'])(
    'returns focus to the search trigger after closing with %s',
    (closeMethod) => {
      render(
        <WorkshopMobileShell>
          <MobileShellChrome
            search={{
              label: '搜索公开内容',
              value: '',
              onValueChange: vi.fn(),
            }}
          />
        </WorkshopMobileShell>,
      );

      fireEvent.click(screen.getByRole('button', { name: '搜索公开内容' }));
      const searchbox = screen.getByRole('searchbox', { name: '搜索公开内容' });
      if (closeMethod === 'Escape') {
        fireEvent.keyDown(searchbox, { key: 'Escape' });
      } else {
        fireEvent.click(screen.getByRole('button', { name: '取消' }));
      }

      expect(screen.getByRole('button', { name: '搜索公开内容' })).toHaveFocus();
    },
  );

  it.each([
    ['/workshop', '公开目录'],
    ['/workshop/configurations', '本地配置预览'],
    ['/workshop/dashboard', '创作中心'],
    ['/workshop/admin/packages', '管理中心'],
  ])('shows scroll-to-top and collapses brand context on scroll on %s', async (pathname, title) => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    mockUsePathname.mockReturnValue(pathname);
    render(<WorkshopMobileShell />);

    const titleElement = document.querySelector('.c-mobile-shell-title');
    expect(titleElement).not.toHaveAttribute('data-brand-collapsed', 'true');
    expect(screen.queryByRole('button', { name: '返回顶部' })).not.toBeInTheDocument();
    expect(document.querySelector('.c-mobile-shell-title__page')).toHaveTextContent(title);

    window.scrollY = 80;
    fireEvent.scroll(window);

    const scrollTopButton = await screen.findByRole('button', { name: '返回顶部' });
    expect(scrollTopButton).toHaveClass('c-mobile-topbar__action', 'c-mobile-topbar__scroll-top');
    expect(titleElement).toHaveAttribute('data-brand-collapsed', 'true');

    fireEvent.click(scrollTopButton);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });

    window.scrollY = 0;
    fireEvent.scroll(window);
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: '返回顶部' })).not.toBeInTheDocument();
      expect(titleElement).not.toHaveAttribute('data-brand-collapsed', 'true');
    });

    scrollTo.mockRestore();
  });

  it('uses instant scrolling when reduced motion is requested', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn(() => ({ matches: true })),
    });

    render(<WorkshopMobileShell />);
    window.scrollY = 80;
    fireEvent.scroll(window);
    fireEvent.click(await screen.findByRole('button', { name: '返回顶部' }));

    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });

    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: originalMatchMedia,
    });
    scrollTo.mockRestore();
  });

  it('supports reusable nested menu choices', () => {
    const selectVersion = vi.fn();
    render(
      <WorkshopMobileShell>
        <MobileShellChrome
          menu={{
            label: '页面设置',
            items: [{
              kind: 'submenu',
              key: 'version',
              label: '版本',
              ariaLabel: '版本 5.2',
              trailing: '5.2',
              items: [
                {
                  key: 'v51',
                  label: '5.1',
                  ariaLabel: '版本 5.1',
                  onSelect: selectVersion,
                },
                {
                  key: 'v52',
                  label: '5.2',
                  ariaLabel: '版本 5.2',
                  checked: true,
                  onSelect: vi.fn(),
                },
              ],
            }],
          }}
        />
      </WorkshopMobileShell>,
    );

    fireEvent.pointerDown(
      screen.getByRole('button', { name: '打开筛选与设置菜单' }),
      { button: 0, ctrlKey: false },
    );
    fireEvent.click(screen.getByRole('menuitem', { name: '版本 5.2' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '版本 5.1' }));

    expect(selectVersion).toHaveBeenCalledTimes(1);
  });

  it('returns focus to the search input after the reset action unmounts', () => {
    const onReset = vi.fn();
    const onValueChange = vi.fn();
    const { rerender } = render(
      <WorkshopMobileShell>
        <MobileShellChrome
          search={{
            label: '搜索公开内容',
            value: '角色卡',
            onValueChange,
            onReset,
            resetLabel: '重置条件',
          }}
        />
      </WorkshopMobileShell>,
    );

    fireEvent.click(screen.getByRole('button', { name: '搜索公开内容' }));

    const search = screen.getByRole('search');
    const reset = within(search).getByRole('button', { name: '重置条件' });

    fireEvent.click(reset);
    expect(onReset).toHaveBeenCalledTimes(1);

    rerender(
      <WorkshopMobileShell>
        <MobileShellChrome
          search={{
            label: '搜索公开内容',
            value: '',
            onValueChange,
            onReset,
            resetLabel: '重置条件',
          }}
        />
      </WorkshopMobileShell>,
    );

    expect(screen.queryByRole('button', { name: '重置条件' })).not.toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: '搜索公开内容' })).toHaveFocus();
  });
});
