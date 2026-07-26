/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MobileShell,
  type MobileShellLinkComponentProps,
} from '@daoyuan/ui/mobile-shell';

import { DirectoryMobileChrome } from './DirectoryMobileChrome';

const replace = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
}));

function TestLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

describe('DirectoryMobileChrome', () => {
  beforeEach(() => {
    replace.mockClear();
  });

  it('resets search and type through the shared mobile menu action', async () => {
    render(
      <MobileShell tabs={[]} title="公开目录" linkComponent={TestLink}>
        <DirectoryMobileChrome
          query={{
            query: '角色卡',
            type: 'mod',
            cursor: null,
            limit: 30,
          }}
        />
      </MobileShell>,
    );

    fireEvent.pointerDown(
      screen.getByRole('button', { name: '打开筛选与设置菜单' }),
      { button: 0, ctrlKey: false },
    );
    const filterActions = await screen.findByRole('group', { name: '公开目录筛选操作' });
    fireEvent.click(within(filterActions).getByRole('button', { name: '重置筛选' }));

    expect(replace).toHaveBeenLastCalledWith('/workshop');

    fireEvent.click(screen.getByRole('button', { name: '搜索公开内容' }));
    expect(screen.getByRole('searchbox', { name: '搜索公开内容' })).toHaveValue('');
  });

  it('opens the mobile type filter from the shared filter action', async () => {
    render(
      <MobileShell tabs={[]} title="公开目录" linkComponent={TestLink}>
        <DirectoryMobileChrome
          query={{
            query: null,
            type: 'all',
            cursor: null,
            limit: 30,
          }}
        />
      </MobileShell>,
    );

    fireEvent.pointerDown(
      screen.getByRole('button', { name: '打开筛选与设置菜单' }),
      { button: 0, ctrlKey: false },
    );
    const filterActions = await screen.findByRole('group', { name: '公开目录筛选操作' });
    fireEvent.click(within(filterActions).getByRole('button', { name: '筛选' }));

    const sheet = await screen.findByRole('dialog', { name: '公开目录筛选' });
    expect(sheet).toHaveAttribute('data-side', 'bottom');
    fireEvent.click(within(sheet).getByRole('radio', { name: '官方 DLC' }));
    expect(replace).toHaveBeenLastCalledWith('/workshop?type=dlc');
  });
});
