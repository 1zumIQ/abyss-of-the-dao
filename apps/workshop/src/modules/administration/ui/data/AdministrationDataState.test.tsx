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
  default: ({ children, ...props }: ComponentProps<'a'>) => (
    <a {...props}>{children}</a>
  ),
}));
vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));
vi.mock('@/modules/shell/ui', () => ({
  StatePanel: () => <div>管理数据暂时不可用</div>,
  WorkshopDataFailure: ({
    error,
    forbiddenActions,
  }: {
    error: { status?: number };
    forbiddenActions?: ComponentProps<'div'>['children'];
  }) => (
    <>
      <h2>{error.status === 401
        ? '登录后继续访问管理中心'
        : '当前账号没有管理权限'}</h2>
      {forbiddenActions}
    </>
  ),
  WorkshopNavigationLink: ({ children, ...props }: ComponentProps<'a'>) => (
    <a {...props}>{children}</a>
  ),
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

    expect(screen.getByRole('heading', { name: '当前账号没有管理权限' }))
      .toBeInTheDocument();
    expect(screen.getByRole('link', { name: '返回创作中心' }))
      .toHaveAttribute('href', '/workshop/dashboard');
    expect(screen.getByRole('link', { name: '返回公开目录' }))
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

    expect(screen.getByRole('heading', { name: '登录后继续访问管理中心' }))
      .toBeInTheDocument();
  });

  it('uses the not-found route only for a genuinely missing resource', () => {
    expect(() => AdministrationDataFailure({
      error: new WorkshopDataError('http', '不存在', 404),
      notFoundWhenMissing: true,
      reset: vi.fn(),
      returnTo: '/workshop/admin/packages',
    })).toThrow('not found');
    expect(mocks.notFound).toHaveBeenCalledOnce();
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
    expect(screen.getByRole('heading', { name: '当前账号没有管理权限' }))
      .toBeInTheDocument();
  });
});
