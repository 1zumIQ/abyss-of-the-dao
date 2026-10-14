import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import ChangelogPage from './page';
import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';

vi.mock('@/modules/catalog/changelog/ui', () => ({ ChangelogTimeline: () => null }));

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@/tooling/testing/mock-next-navigation'); return createNextNavigationMock({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/changelog',
}); });

vi.mock('next/link', async () => {
  const React = await vi.importActual<typeof import('react')>('react');

  return {
    __esModule: true,
    default: ({
      href,
      as: displayHref,
      prefetch: _prefetch,
      onNavigate: _onNavigate,
      scroll: _scroll,
      children,
      ...props
    }: {
      href: string;
      as?: string;
      prefetch?: boolean | null;
      onNavigate?: unknown;
      scroll?: unknown;
      children?: ReactNode;
    }) => React.createElement('a', {
      href: displayHref ?? href,
      ...props,
    }, children),
    useLinkStatus: () => ({ pending: false }),
  };
});

async function renderChangelogPage() {
  const tree = await ChangelogPage();
  return render(tree);
}

describe('Changelog route chrome', () => {
  it('exposes the section routes and marks the current section', async () => {
    await renderChangelogPage();
    fireEvent.click(screen.getByRole('button', { name: '切换栏目：Changelog' }));

    for (const [name, href] of [
      ['人物列表', '/v54'], ['设定集', '/v54/lore'],
      ['气运库', '/v54/fortunes'], ['Changelog', '/changelog'],
    ]) {
      const link = screen.getByRole('link', { name });
      expect(link).toHaveAttribute('href', href);
    }

    expect(screen.getByRole('link', { name: 'Changelog' }))
      .toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: '人物列表' }))
      .not.toHaveAttribute('aria-current');

    expect(screen.getByRole('link', { name: '道渊工坊' })).toHaveAttribute(
      'href',
      '/workshop',
    );
    await flushPendingUpdates();
    fireEvent.click(screen.getByRole('button', { name: '切换栏目：Changelog' }));
    await flushPendingUpdates();
  });

  it('renders the page-owned header, directory and reader shell', async () => {
    await renderChangelogPage();

    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('main', { name: '更新日志' })).toBeInTheDocument();
    expect(screen.getByText('版本目录')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '版本更新日志' })).toBeInTheDocument();
  });

});
