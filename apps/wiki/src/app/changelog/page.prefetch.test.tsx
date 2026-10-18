import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import ChangelogLayout from './layout';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/changelog',
}));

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

async function renderChangelogLayout() {
  const tree = await ChangelogLayout({
    children: <div data-testid="changelog-content-slot" />,
    modal: <div data-testid="changelog-modal-slot" />,
  });
  return render(tree);
}

describe('Changelog route chrome', () => {
  it('keeps top navigation prefetching in the layout chrome', async () => {
    await renderChangelogLayout();

    expect(screen.queryByRole('link', { name: '主页' })).not.toBeInTheDocument();

    for (const name of ['人物列表', '设定集', '气运库', 'Changelog']) {
      const link = screen.getByRole('link', { name });
      expect(link).toHaveAttribute('data-next-link', 'true');
      expect(link).not.toHaveAttribute('data-prefetch');
    }

    expect(screen.getByRole('link', { name: 'Changelog' }))
      .toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: '人物列表' }))
      .not.toHaveAttribute('aria-current');

    expect(screen.getByRole('link', { name: '创意工坊' })).toHaveAttribute(
      'href',
      '/workshop',
    );
    expect(screen.getByRole('link', { name: '创意工坊' }))
      .not.toHaveAttribute('data-next-link');
  });

  it('renders changelog sidebar and route children from the layout', async () => {
    await renderChangelogLayout();

    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByText('更新日志')).toBeInTheDocument();
    expect(screen.getByText('版本目录')).toBeInTheDocument();
    expect(screen.getByTestId('changelog-content-slot')).toBeInTheDocument();
    expect(screen.getByTestId('changelog-modal-slot')).toBeInTheDocument();
  });

});
