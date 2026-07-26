/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MobileShellChrome } from '@daoyuan/ui/mobile-shell';

import { WorkshopMobileShell } from './WorkshopMobileShell';

const mockUsePathname = vi.hoisted(() => vi.fn(() => '/workshop'));
const mockEmbedMode = vi.hoisted(() => vi.fn(() => 'independent'));
const mockOpenSettings = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  usePathname: () => mockUsePathname(),
}));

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
    expect(within(tabBar).getByRole('link', { name: '设置' })).toHaveAttribute('href', '/workshop/configurations');
    expect(within(tabBar).getByRole('link', { name: '创作' })).toHaveAttribute('href', '/workshop/dashboard');
    expect(within(tabBar).getByRole('link', { name: '管理' })).toHaveAttribute('href', '/workshop/admin/packages');
    expect(within(tabBar).getByRole('link', { name: 'WIKI' })).toHaveAttribute('href', '/');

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

  it.each([
    ['/workshop/packages/example', '目录', '公开目录'],
    ['/workshop/configurations', '设置', '本地配置预览'],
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
    expect(within(tabBar).getByRole('link', { name: '管理' })).toHaveAttribute('target', '_blank');
    expect(within(tabBar).getByRole('link', { name: '管理' })).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('hides the mobile chrome on draft editor routes', () => {
    mockUsePathname.mockReturnValue('/workshop/drafts/draft-1');
    render(<WorkshopMobileShell />);

    expect(screen.queryByRole('navigation', { name: 'Workshop 标签导航' })).not.toBeInTheDocument();
    expect(document.querySelector('.c-mobile-topbar')).toBeNull();
  });

  it('opens the account settings from the collapse menu footer', () => {
    render(<WorkshopMobileShell />);

    fireEvent.pointerDown(screen.getByRole('button', { name: '打开筛选与设置菜单' }), { button: 0, ctrlKey: false });
    const menu = screen.getByRole('menu');
    fireEvent.click(within(menu).getByRole('menuitem', { name: '设置' }));

    expect(mockOpenSettings).toHaveBeenCalledTimes(1);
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

  it('limits the shared scroll-to-top action to directory routes', async () => {
    const { rerender } = render(<WorkshopMobileShell />);

    window.scrollY = 80;
    fireEvent.scroll(window);
    expect(await screen.findByRole('button', { name: '返回顶部' })).toBeInTheDocument();

    mockUsePathname.mockReturnValue('/workshop/configurations');
    rerender(<WorkshopMobileShell />);
    expect(screen.queryByRole('button', { name: '返回顶部' })).not.toBeInTheDocument();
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

  it('shows an icon-only reset inside a non-empty mobile search field', () => {
    const onReset = vi.fn();
    render(
      <WorkshopMobileShell>
        <MobileShellChrome
          search={{
            label: '搜索公开内容',
            value: '角色卡',
            onValueChange: vi.fn(),
            onReset,
            resetLabel: '重置条件',
          }}
        />
      </WorkshopMobileShell>,
    );

    fireEvent.click(screen.getByRole('button', { name: '搜索公开内容' }));

    const search = screen.getByRole('search');
    const reset = within(search).getByRole('button', { name: '重置条件' });
    expect(reset).toHaveClass('c-mobile-topbar__search-reset');
    expect(reset).toHaveTextContent('');

    fireEvent.click(reset);
    expect(onReset).toHaveBeenCalledTimes(1);
  });
});
