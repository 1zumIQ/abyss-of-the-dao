import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import ChangelogPage from './page';
import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';

vi.mock('@/modules/catalog/changelog/ui', async () => {
  const React = await vi.importActual<typeof import('react')>('react');

  return {
    __esModule: true,
    ChangelogTimeline: () => React.createElement('div', { 'data-testid': 'changelog-timeline' }),
  };
});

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
      prefetch,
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
      'data-next-link': 'true',
      ...(prefetch === undefined ? {} : { 'data-prefetch': String(prefetch) }),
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
  it('keeps intent-only top navigation in the page chrome', async () => {
    await renderChangelogPage();
    fireEvent.click(screen.getByRole('button', { name: '切换栏目：Changelog' }));

    expect(screen.queryByRole('link', { name: '主页' })).not.toBeInTheDocument();

    for (const name of ['人物列表', '设定集', '气运库', 'Changelog']) {
      const link = screen.getByRole('link', { name });
      expect(link).toHaveAttribute('data-next-link', 'true');
      expect(link).toHaveAttribute('data-prefetch', 'false');
    }

    expect(screen.getByRole('link', { name: 'Changelog' }))
      .toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: '人物列表' }))
      .not.toHaveAttribute('aria-current');

    expect(screen.getByRole('link', { name: '道渊工坊' })).toHaveAttribute(
      'href',
      '/workshop',
    );
    expect(screen.getByRole('link', { name: '道渊工坊' }))
      .not.toHaveAttribute('data-next-link');
    await flushPendingUpdates();
    fireEvent.click(screen.getByRole('button', { name: '切换栏目：Changelog' }));
    await flushPendingUpdates();
  });

  it('renders the changelog shell with sidebar and timeline from the page', async () => {
    await renderChangelogPage();

    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('main', { name: '更新日志' })).toBeInTheDocument();
    expect(screen.getByText('版本目录')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '版本更新日志' })).toBeInTheDocument();
    expect(screen.getByTestId('changelog-timeline')).toBeInTheDocument();
  });

});
