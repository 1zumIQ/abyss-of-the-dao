import { render, screen } from '@testing-library/react';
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
      prefetch: _prefetch,
      children,
      ...props
    }: {
      href: string;
      prefetch?: boolean | null;
      children?: ReactNode;
    }) => React.createElement('a', {
      href,
      ...props,
    }, children),
    useLinkStatus: () => ({ pending: mockPending() }),
  };
});

describe('WikiMainNavigationLink', () => {
  it('preserves the canonical href and current-page semantics', () => {
    render(
      <WikiMainNavigationLink
        href="/v52/lore"
        className="custom-link"
        aria-current="page"
      >
        Lore
      </WikiMainNavigationLink>,
    );

    const link = screen.getByRole('link', { name: "Lore" });
    expect(link).toHaveAttribute('href', '/v52/lore');

    expect(link).toHaveAttribute('aria-current', 'page');

  });

  it('exposes pending as a busy state without changing the link name', () => {
    mockPending.mockReturnValue(true);

    render(
      <WikiMainNavigationLink href="/v52/fortunes">
        Fortune library
      </WikiMainNavigationLink>,
    );

    const link = screen.getByRole('link', { name: "Fortune library" });

    expect(link).not.toHaveAttribute('aria-current');
    expect(link).toHaveAttribute('aria-busy', 'true');
  });
});
