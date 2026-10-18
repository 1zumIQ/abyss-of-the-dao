/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { WorkshopDataError } from '@/modules/client-data';

import { AdministrationDataFailure } from './AdministrationDataState';

const mocks = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw new Error('not found');
  }),
}));

vi.mock('next/link', () => ({
  default: ({ children, prefetch: _prefetch, ...props }: ComponentProps<'a'> & { prefetch?: boolean | null }) => (
    <a {...props}>{children}</a>
  ),
}));
vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));
vi.mock('@/modules/shell/ui/useWorkshopBrowserAuth', () => ({
  useWorkshopBrowserAuth: () => ({ snapshot: { status: 'unauthenticated' } }),
}));
vi.mock('@/modules/shell/ui/WorkshopLoginAction', () => ({
  WorkshopLoginAction: () => <button type="button">Sign in</button>,
}));

describe('AdministrationDataFailure', () => {
  it('renders explicit recovery for an authenticated account without permission', () => {
    render(
      <AdministrationDataFailure
        error={new WorkshopDataError('http', '没有权限', 403)}
        reset={vi.fn()}
        returnTo="/workshop/admin/packages"
      />,
    );

    expect(screen.getByRole('heading', { name: "This account does not have administrator permissions" }))
      .toBeInTheDocument();
    expect(screen.getByRole('link', { name: "Return to creation center" }))
      .toHaveAttribute('href', '/workshop/dashboard');
    expect(screen.getByRole('link', { name: "Return to public directory" }))
      .toHaveAttribute('href', '/workshop');
    expect(mocks.notFound).not.toHaveBeenCalled();
  });

  it('keeps login recovery for an unauthenticated request', () => {
    render(
      <AdministrationDataFailure
        error={new WorkshopDataError('http', '请先登录', 401)}
        reset={vi.fn()}
        returnTo="/workshop/admin/packages"
      />,
    );

    expect(screen.getByRole('heading', { name: /sign in.*administration/iu }))
      .toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  });

  it('uses the not-found route only for a genuinely missing resource', () => {
    expect(() => render(
      <AdministrationDataFailure
        error={new WorkshopDataError('http', '不存在', 404)}
        notFoundWhenMissing
        reset={vi.fn()}
        returnTo="/workshop/admin/packages"
      />,
    )).toThrow('not found');
    expect(mocks.notFound).toHaveBeenCalled();
  });

  it('presents a missing collection endpoint as a service failure', () => {
    render(
      <AdministrationDataFailure
        error={new WorkshopDataError('http', '不存在', 404)}
        reset={vi.fn()}
        returnTo="/workshop/admin/packages"
      />,
    );

    expect(mocks.notFound).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: /administration.*unavailable/iu }))
      .toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeEnabled();
  });
});
