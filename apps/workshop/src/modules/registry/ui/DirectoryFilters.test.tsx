/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { DirectoryFilters } from './DirectoryFilters';

vi.mock('next/form', () => ({
  default: ({
    action,
    ...props
  }: ComponentPropsWithoutRef<'form'> & { action: string }) => (
    <form action={action} {...props} />
  ),
}));
vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    ...props
  }: Readonly<{ children: ReactNode; href: string }>) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

describe('DirectoryFilters progressive enhancement', () => {
  it('renders a complete native search form before mobile enhancement hydrates', () => {
    render(
      <DirectoryFilters
        query={{
          cursor: null,
          limit: 30,
          query: '角色卡',
          type: 'mod',
        }}
      />,
    );

    const form = screen.getByRole('search');
    expect(form).toHaveAttribute('action', '/workshop');
    expect(screen.getByRole('searchbox', { name: '搜索公开内容' }))
      .toHaveValue('角色卡');
    expect(screen.getByRole('combobox', { name: '内容类型' }))
      .toHaveValue('mod');
    expect(screen.getByRole('button', { name: '搜索' })).toHaveAttribute(
      'type',
      'submit',
    );
    expect(screen.getByRole('link', { name: '清除' })).toHaveAttribute(
      'href',
      '/workshop',
    );
    expect(document.documentElement).not.toHaveAttribute(
      'data-workshop-directory-enhanced',
    );
  });
});
