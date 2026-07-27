/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { RegistryPagination } from './RegistryPagination';

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    ...props
  }: Readonly<{ children: ReactNode; href: string }>) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

describe('RegistryPagination', () => {
  it('renders accurate, progressive-enhancement-safe replacement navigation', () => {
    render(
      <RegistryPagination
        ariaLabel="公开目录分页"
        href={'/workshop?cursor=next' as never}
      />,
    );

    const next = screen.getByRole('link', { name: '下一页' });
    expect(next).toHaveAttribute('rel', 'next');
    expect(next).toHaveAttribute('href', '/workshop?cursor=next');
    expect(next).toHaveAttribute('data-registry-pagination-next');
    expect(screen.getByRole('navigation', {
      name: '公开目录分页',
    })).toContainElement(next);
  });

  it('omits the navigation when there is no next keyset cursor', () => {
    render(
      <RegistryPagination
        ariaLabel="公开目录分页"
        href={null}
      />,
    );
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });
});
