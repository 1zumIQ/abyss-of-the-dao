/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';

import {
  MobileShell,
  type MobileShellLinkComponentProps,
} from '@daoyuan/ui/mobile-shell';

import { AdministrationPage } from './admin-page';

const mockPush = vi.hoisted(() => vi.fn());
const originalParentDescriptor = Object.getOwnPropertyDescriptor(window, 'parent');

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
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
      ...(prefetch === undefined ? {} : { 'data-prefetch': String(prefetch) }),
      ...props,
    }, children),
  };
});

function TestLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

function renderAdminPage(section: 'card-manifests' | 'packages' | 'publishers') {
  return render(
    <MobileShell
      tabs={[]}
      title="管理中心"
      linkComponent={TestLink}
    >
      <AdministrationPage
        lead="管理区说明"
        section={section}
        title="内容管理"
      >
        <p>管理区内容</p>
      </AdministrationPage>
    </MobileShell>,
  );
}

function embedWindow(): void {
  Object.defineProperty(window, 'parent', {
    configurable: true,
    value: { postMessage: vi.fn() },
  });
}

describe('AdministrationPage', () => {
  afterEach(() => {
    if (originalParentDescriptor) {
      Object.defineProperty(window, 'parent', originalParentDescriptor);
    }
    vi.unstubAllGlobals();
  });

  it('keeps every governance destination visible on the content section', () => {
    renderAdminPage('packages');

    const navigation = screen.getByRole('navigation', { name: '管理区导航' });
    const contentLink = within(navigation).getByRole('link', { name: '内容管理' });

    expect(contentLink).toHaveAttribute('href', '/workshop/admin/packages');
    expect(contentLink).toHaveAttribute('aria-current', 'page');
    const publisherLink = within(navigation).getByRole('link', { name: '发布者管理' });
    const cleanupLink = within(navigation).getByRole('link', { name: '清理异常' });
    const cardManifestLink = within(navigation).getByRole('link', { name: '卡片清单' });
    expect(publisherLink).toHaveAttribute('href', '/workshop/admin/publishers');
    expect(cleanupLink).toHaveAttribute('href', '/workshop/admin/cleanup');
    expect(cardManifestLink).toHaveAttribute('href', '/workshop/admin/card-manifests');

    for (const link of [contentLink, publisherLink, cleanupLink, cardManifestLink]) {
      expect(link).toHaveAttribute('data-prefetch', 'false');
    }

    const reviewLink = within(navigation).getByRole('link', { name: '审核工作台' });
    expect(reviewLink).toHaveAttribute('href', '/workshop/review');
    expect(reviewLink).toHaveAttribute('data-prefetch', 'false');
    expect(reviewLink).not.toHaveAttribute('aria-current');
    expect(screen.queryByRole('link', { name: '创作中心' })).not.toBeInTheDocument();
  });

  it('moves the management navigation into the mobile menu with the current section marked', async () => {
    renderAdminPage('packages');

    fireEvent.pointerDown(
      screen.getByRole('button', { name: '打开筛选与设置菜单' }),
      { button: 0, ctrlKey: false },
    );
    await flushPendingUpdates();
    const menu = screen.getByRole('menu');
    const menuLabels = within(menu).queryAllByRole('menuitem').map(
      (item) => item.textContent,
    );
    expect(menuLabels).toEqual([
      '审核工作台',
      '内容管理',
      '发布者管理',
      '清理异常',
      '卡片清单',
    ]);

    expect(within(menu).getByRole('menuitem', { name: '内容管理' })
      .querySelector('.c-mobile-menu__trailing')).not.toBeNull();
    expect(within(menu).getByRole('menuitem', { name: '审核工作台' })
      .querySelector('.c-mobile-menu__trailing')).toBeNull();

    mockPush.mockClear();
    fireEvent.click(within(menu).getByRole('menuitem', { name: '发布者管理' }));
    await flushPendingUpdates();
    expect(mockPush).toHaveBeenCalledWith('/workshop/admin/publishers');
  });

  it('opens administration destinations in a new window from the menu in embed mode', async () => {
    embedWindow();
    const openMock = vi.fn();
    vi.stubGlobal('open', openMock);
    renderAdminPage('packages');

    fireEvent.pointerDown(
      screen.getByRole('button', { name: '打开筛选与设置菜单' }),
      { button: 0, ctrlKey: false },
    );
    await flushPendingUpdates();
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: '内容管理' }));
    await flushPendingUpdates();

    expect(mockPush).not.toHaveBeenCalled();
    expect(openMock).toHaveBeenCalledWith(
      '/workshop/admin/packages',
      '_blank',
      'noopener,noreferrer',
    );
  });
});
