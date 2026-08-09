import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { WikiMainNavigationLink } from './WikiMainNavigationLink';

const mockPending = vi.hoisted(() => vi.fn(() => false));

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
    useLinkStatus: () => ({ pending: mockPending() }),
  };
});

describe('WikiMainNavigationLink', () => {
  it('waits for user intent before prefetching and merges the navigation class', () => {
    render(
      <WikiMainNavigationLink
        href="/v52/lore"
        className="custom-link"
        aria-current="page"
      >
        设定集
      </WikiMainNavigationLink>,
    );

    const link = screen.getByRole('link', { name: '设定集' });
    expect(link).toHaveAttribute('data-next-link', 'true');
    expect(link).toHaveAttribute('data-prefetch', 'false');
    expect(link).toHaveAttribute('aria-current', 'page');
    expect(link).toHaveClass('c-wiki-main-navigation-link', 'custom-link');

    fireEvent.mouseEnter(link);

    expect(link).toHaveAttribute('data-prefetch', 'true');

    fireEvent.mouseLeave(link);

    expect(link).toHaveAttribute('data-prefetch', 'false');
  });

  it('exposes pending as a busy state without changing the link name', () => {
    mockPending.mockReturnValue(true);

    render(
      <WikiMainNavigationLink href="/v52/fortunes">
        气运库
      </WikiMainNavigationLink>,
    );

    const link = screen.getByRole('link', { name: '气运库' });
    const marker = link.querySelector('.c-wiki-main-navigation-link__pending-marker');

    expect(link).not.toHaveAttribute('aria-current');
    expect(link).toHaveAttribute('aria-busy', 'true');
    expect(marker).toHaveAttribute('aria-hidden', 'true');
    expect(marker).toHaveAttribute('data-pending', 'true');
  });
});
