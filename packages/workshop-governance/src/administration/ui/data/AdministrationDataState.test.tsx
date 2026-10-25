/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { WorkshopDataError } from '@daoyuan/workshop-client/data';

import {
  AdministrationDataFailure,
  AdministrationDataState,
} from './AdministrationDataState';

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
vi.mock('@daoyuan/workshop-client/shell/useWorkshopBrowserAuth', () => ({
  useWorkshopBrowserAuth: () => ({ snapshot: { status: 'unauthenticated' } }),
}));
vi.mock('@daoyuan/workshop-client/shell/LoginAction', () => ({
  LoginAction: () => <button type="button">Sign in</button>,
}));

function renderDataState(state: Readonly<{
  data: Readonly<{ label: string }> | undefined;
  error: unknown;
  mutate?: () => Promise<unknown>;
}>, notFoundWhenMissing?: boolean) {
  return render(
    <AdministrationDataState
      loadingDescription="Reading the current filters"
      loadingTitle="Loading packages"
      notFoundWhenMissing={notFoundWhenMissing}
      returnTo="/workshop/admin/packages"
      state={{ mutate: vi.fn(async () => undefined), ...state }}
    >
      {(data, actionsDisabled) => (
        <button disabled={actionsDisabled} type="button">{data.label}</button>
      )}
    </AdministrationDataState>,
  );
}

describe('AdministrationDataState', () => {
  it('withdraws cached data when a refresh loses access', () => {
    renderDataState({
      data: { label: 'Unlist package' },
      error: new WorkshopDataError('http', '没有权限', 403),
    });

    expect(screen.getByRole('heading', { name: "This account does not have administrator permissions" }))
      .toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Unlist package' }))
      .not.toBeInTheDocument();
  });

  it('replaces missing data with a retryable failure', () => {
    const mutate = vi.fn(async () => undefined);
    renderDataState({
      data: undefined,
      error: new WorkshopDataError('http', '暂不可用', 503),
      mutate,
    });

    expect(screen.getByRole('heading', { name: /administration.*unavailable/iu }))
      .toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  it('routes a missing resource to not-found when the view asks for it', () => {
    expect(() => renderDataState({
      data: undefined,
      error: new WorkshopDataError('http', '不存在', 404),
    }, true)).toThrow('not found');
    expect(mocks.notFound).toHaveBeenCalled();
  });

  it('shows the view-specific loading state before the first response', () => {
    renderDataState({ data: undefined, error: undefined });

    expect(screen.getByRole('heading', { name: 'Loading packages' }))
      .toBeInTheDocument();
    expect(screen.getByText('Reading the current filters')).toBeInTheDocument();
  });
});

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
