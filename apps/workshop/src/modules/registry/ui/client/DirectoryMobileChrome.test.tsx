/** @vitest-environment jsdom */

import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MobileShell,
  type MobileShellLinkComponentProps,
} from '@daoyuan/ui/mobile-shell';

import { DirectoryMobileChrome } from './DirectoryMobileChrome';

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
