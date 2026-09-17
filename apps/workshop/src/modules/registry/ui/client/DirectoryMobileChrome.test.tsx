/** @vitest-environment jsdom */

import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { useState } from 'react';
import { ConsumerPackageDirectory } from './ConsumerPackageDirectory';
import { DirectorySortMenuProvider } from './DirectorySortMenuSlot';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { PublicDirectorySort } from '@/modules/registry/domain/directory-sort';

import {
  MobileShell,
  type MobileShellLinkComponentProps,
} from '@daoyuan/ui/mobile-shell';

import { DirectoryMobileChrome } from './DirectoryMobileChrome';

vi.mock('./use-package-download-counts', () => ({
  usePackageDownloadCounts: () => ({ counts: new Map(), failed: false, retry: vi.fn() }),
}));

function SortMenuHarness() {
  const [sort, setSort] = useState<PublicDirectorySort>('latest');
  return <DirectorySortMenuProvider>
    <DirectoryMobileChrome />
    <ConsumerPackageDirectory items={[]} sort={sort} onSortChange={setSort}
      title="公开内容" titleId="sort-test-title" />
  </DirectorySortMenuProvider>;
}

function TestLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

function renderChrome(searchParams: string, onUrlUpdate = vi.fn()) {
  return render(
    <NuqsTestingAdapter searchParams={searchParams} onUrlUpdate={onUrlUpdate}>
      <MobileShell tabs={[]} title="公开目录" linkComponent={TestLink}>
        <DirectoryMobileChrome />
      </MobileShell>
    </NuqsTestingAdapter>,
  );
}

describe('DirectoryMobileChrome', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('data-workshop-directory-enhanced');
  });

  it('keeps the segmented sort inside the menu and retains selection when reopening it', async () => {
    render(<NuqsTestingAdapter><MobileShell tabs={[]} title="公开目录" linkComponent={TestLink}>
      <SortMenuHarness />
    </MobileShell></NuqsTestingAdapter>);
    expect(within(screen.getByRole('banner')).queryByRole('group', { name: '目录排序' })).not.toBeInTheDocument();
    const openMenu = () => fireEvent.pointerDown(screen.getByRole('button', { name: '打开筛选与设置菜单' }), { button: 0, ctrlKey: false });
    openMenu();
    const menu = await screen.findByRole('menu');
    const random = within(menu).getByRole('radio', { name: '随机排序' });
    fireEvent.click(random);
    expect(random).toHaveAttribute('aria-checked', 'true');
    const downloads = within(menu).getByRole('radio', { name: '按下载量排序' });
    expect(downloads).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(downloads);
    expect(downloads).toHaveAttribute('aria-checked', 'true');
    expect(menu).toBeInTheDocument();
    fireEvent.keyDown(downloads, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    openMenu();
    expect(within(await screen.findByRole('menu')).getByRole('radio', { name: '按下载量排序' })).toHaveAttribute('aria-checked', 'true');
  });

  it('offers installed scope in the menu, preserves it on reopen, and leaves favorites disabled', async () => {
    function ScopeMenuHarness() {
      const [scope, setScope] = useState<'all' | 'installed'>('all');
      return <DirectoryMobileChrome scope={scope} onScopeChange={setScope} />;
    }
    render(<NuqsTestingAdapter><MobileShell tabs={[]} title="公开目录" linkComponent={TestLink}>
      <ScopeMenuHarness />
    </MobileShell></NuqsTestingAdapter>);
    const openMenu = () => fireEvent.pointerDown(screen.getByRole('button', { name: '打开筛选与设置菜单' }), { button: 0, ctrlKey: false });
    openMenu();
    const menu = await screen.findByRole('menu');
    const installed = within(menu).getByRole('radio', { name: '已安装' });
    expect(within(menu).getByRole('radio', { name: '已收藏' })).toBeDisabled();
    fireEvent.click(installed);
    expect(installed).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(installed, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    openMenu();
    expect(within(await screen.findByRole('menu')).getByRole('radio', { name: '已安装' }))
      .toHaveAttribute('aria-checked', 'true');
  });

  it('resets search, type, and tag through the shared mobile menu action', async () => {
    const onUrlUpdate = vi.fn();
    renderChrome('?query=%E8%A7%92%E8%89%B2%E5%8D%A1&type=mod&tag=character', onUrlUpdate);

    fireEvent.pointerDown(
      screen.getByRole('button', { name: '打开筛选与设置菜单' }),
      { button: 0, ctrlKey: false },
    );
    const filterActions = await screen.findByRole('group', { name: '公开目录筛选操作' });
    fireEvent.click(within(filterActions).getByRole('button', { name: '重置筛选' }));

    await waitFor(() => {
      expect(onUrlUpdate.mock.calls.at(-1)?.[0]).toMatchObject({
        searchParams: new URLSearchParams(),
      });
    });

    fireEvent.click(screen.getByRole('button', { name: '搜索公开内容' }));
    expect(screen.getByRole('searchbox', { name: '搜索公开内容' })).toHaveValue('');
  });

  it('selects a controlled tag within its own keyboard group', async () => {
    const onUrlUpdate = vi.fn();
    renderChrome('', onUrlUpdate);

    fireEvent.pointerDown(
      screen.getByRole('button', { name: '打开筛选与设置菜单' }),
      { button: 0, ctrlKey: false },
    );
    const filterActions = await screen.findByRole('group', { name: '公开目录筛选操作' });
    fireEvent.click(within(filterActions).getByRole('button', { name: '筛选' }));

    const sheet = await screen.findByRole('dialog', { name: '公开目录筛选' });
    expect(within(sheet).getByRole('radiogroup', { name: '内容类型' }))
      .toBeInTheDocument();
    const themes = within(sheet).getByRole('radiogroup', { name: '主题标签' });
    const allThemes = within(themes).getByRole('radio', { name: '全部主题' });
    const other = within(themes).getByRole('radio', { name: '其它' });

    fireEvent.keyDown(allThemes, { key: 'End' });
    expect(other).toHaveFocus();
    expect(other).toHaveAttribute('aria-checked', 'true');
    await waitFor(() => {
      expect(onUrlUpdate.mock.calls.at(-1)?.[0]).toMatchObject({
        searchParams: new URLSearchParams('tag=other'),
      });
    });

    fireEvent.click(within(themes).getByRole('radio', { name: '角色' }));
    await waitFor(() => {
      expect(onUrlUpdate.mock.calls.at(-1)?.[0]).toMatchObject({
        searchParams: new URLSearchParams('tag=character'),
      });
    });
  });

  it('opens the mobile type filter from the shared filter action', async () => {
    const onUrlUpdate = vi.fn();
    renderChrome('', onUrlUpdate);

    fireEvent.pointerDown(
      screen.getByRole('button', { name: '打开筛选与设置菜单' }),
      { button: 0, ctrlKey: false },
    );
    const filterActions = await screen.findByRole('group', { name: '公开目录筛选操作' });
    fireEvent.click(within(filterActions).getByRole('button', { name: '筛选' }));

    const sheet = await screen.findByRole('dialog', { name: '公开目录筛选' });
    const all = within(sheet).getByRole('radio', { name: '全部类型' });
    const dlc = within(sheet).getByRole('radio', { name: '官方 DLC' });
    const mod = within(sheet).getByRole('radio', { name: '社区 MOD' });
    await waitFor(() => expect(all).toHaveFocus());
    expect(all).toHaveAttribute('tabindex', '0');
    expect(dlc).toHaveAttribute('tabindex', '-1');

    fireEvent.keyDown(all, { key: 'End' });
    expect(mod).toHaveFocus();
    expect(mod).toHaveAttribute('aria-checked', 'true');
    await waitFor(() => {
      expect(onUrlUpdate.mock.calls.at(-1)?.[0]).toMatchObject({
        searchParams: new URLSearchParams('type=mod'),
      });
    });

    fireEvent.keyDown(mod, { key: 'ArrowRight' });
    expect(all).toHaveFocus();
    expect(all).toHaveAttribute('aria-checked', 'true');
    await waitFor(() => {
      expect(onUrlUpdate.mock.calls.at(-1)?.[0]).toMatchObject({
        searchParams: new URLSearchParams(),
      });
    });

    fireEvent.click(dlc);
    await waitFor(() => {
      expect(onUrlUpdate.mock.calls.at(-1)?.[0]).toMatchObject({
        searchParams: new URLSearchParams('type=dlc'),
      });
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '打开筛选与设置菜单' })).toHaveFocus();
    });
  });

  it('restores focus to the persistent menu trigger after the drawer close button', async () => {
    renderChrome('');

    const menuTrigger = screen.getByRole('button', { name: '打开筛选与设置菜单' });
    fireEvent.pointerDown(menuTrigger, { button: 0, ctrlKey: false });
    const filterActions = await screen.findByRole('group', { name: '公开目录筛选操作' });
    fireEvent.click(within(filterActions).getByRole('button', { name: '筛选' }));

    const sheet = await screen.findByRole('dialog', { name: '公开目录筛选' });
    fireEvent.click(within(sheet).getByRole('button', { name: '关闭' }));

    await waitFor(() => expect(menuTrigger).toHaveFocus());
  });

  it('marks the enhanced chrome only after hydration', () => {
    const view = renderChrome('');

    expect(document.documentElement).toHaveAttribute(
      'data-workshop-directory-enhanced',
      'true',
    );
    view.unmount();
    expect(document.documentElement).not.toHaveAttribute(
      'data-workshop-directory-enhanced',
    );
  });
});
