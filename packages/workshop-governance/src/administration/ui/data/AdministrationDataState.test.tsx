/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkshopDataError } from '@daoyuan/workshop-client/data';
import type { WorkshopAdministrationNavigationViewV1 } from '@daoyuan/workshop-governance/administration/domain';

import {
  ManagementNavigationAccessProvider,
  ManagementPage,
} from '../administration-navigation';
import {
  AdministrationDataFailure,
  AdministrationDataState,
  type AdministrationMissingRecord,
} from './AdministrationDataState';

const mocks = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw new Error('not found');
  }),
  snapshot: { status: 'unauthenticated' } as {
    status: string;
    session?: { profile: { username: string; displayName: string } };
  },
}));

vi.mock('next/link', () => ({
  default: ({ children, prefetch: _prefetch, ...props }: ComponentProps<'a'> & { prefetch?: boolean | null }) => (
    <a {...props}>{children}</a>
  ),
}));
vi.mock('next/navigation', () => ({
  notFound: mocks.notFound,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));
vi.mock('@daoyuan/workshop-client/shell/useWorkshopBrowserAuth', () => ({
  useWorkshopBrowserAuth: () => ({ snapshot: mocks.snapshot }),
}));
vi.mock('@daoyuan/workshop-client/shell/LoginAction', () => ({
  LoginAction: () => <button type="button">Sign in</button>,
}));

beforeEach(() => {
  mocks.snapshot = { status: 'unauthenticated' };
  mocks.notFound.mockClear();
});

function renderDataState(state: Readonly<{
  data: Readonly<{ label: string }> | undefined;
  error: unknown;
  mutate?: () => Promise<unknown>;
}>, missing?: AdministrationMissingRecord) {
  return render(
    <AdministrationDataState
      loadingDescription="Reading the current filters"
      loadingTitle="Loading packages"
      missing={missing}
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

    expect(screen.getByRole('heading', { name: 'This page is for administrators' }))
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

    expect(screen.getByRole('heading', { name: 'Administration couldn’t load' }))
      .toBeInTheDocument();
    expect(screen.getByRole('alert'))
      .toHaveTextContent('The server didn’t answer. Your search and filters are kept; try again in a moment.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  it('keeps a missing record inside the frame with the way back to its list', () => {
    renderDataState({
      data: undefined,
      error: new WorkshopDataError('http', '不存在', 404),
    }, {
      title: 'This work isn’t here',
      requested: '019b1022-8a8e-7a86-96e8-3d458ac39601',
      back: { href: '/workshop/admin/packages', label: 'Back to Works', list: 'Works' },
    });

    expect(mocks.notFound).not.toHaveBeenCalled();
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(crumbs).getByRole('link', { name: 'Works' }))
      .toHaveAttribute('href', '/workshop/admin/packages');
    expect(crumbs).toHaveTextContent('Not found');
    expect(screen.getByRole('heading', { name: 'This work isn’t here' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Works' }))
      .toHaveAttribute('href', '/workshop/admin/packages');
    // The board names the requested ID without a copy button.
    expect(screen.getByText('Requested')).toBeInTheDocument();
    expect(screen.getByTitle('019b1022-8a8e-7a86-96e8-3d458ac39601')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /copy/iu })).not.toBeInTheDocument();
  });

  it('shows one list-shaped loading state before the first response', () => {
    renderDataState({ data: undefined, error: undefined });

    expect(screen.getByRole('status', { name: 'Loading packages' }))
      .toHaveTextContent('Reading the current filters');
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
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

    expect(screen.getByRole('heading', { name: 'This page is for administrators' }))
      .toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('An administrator can grant it access.');
    expect(screen.getByRole('alert')).not.toHaveTextContent(/sign in/iu);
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

    expect(screen.getByRole('heading', { name: 'Sign in to manage the Workshop' }))
      .toBeInTheDocument();
    expect(screen.getByRole('alert'))
      .toHaveTextContent('Administration needs a Discord sign-in. Embedded Tavern sessions don’t count.');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  });

  it('tells a signed-in reviewer who they are and sends them back to the Review desk', () => {
    mocks.snapshot = {
      status: 'authenticated',
      session: { profile: { username: 'moxuan', displayName: '墨轩' } },
    };
    const reviewer: WorkshopAdministrationNavigationViewV1 = {
      access: 'reviewer',
      destinations: ['review', 'packages', 'wiki'],
      counts: { pendingReviews: null, stalledCleanup: null, failedWikiRuns: null },
    };
    render(
      <ManagementNavigationAccessProvider value={reviewer}>
        <ManagementPage lead="Manage accounts" section="publishers" title="Publishers">
          <AdministrationDataFailure
            error={new WorkshopDataError('http', '没有权限', 403)}
            reset={vi.fn()}
            returnTo="/workshop/admin/publishers"
          />
        </ManagementPage>
      </ManagementNavigationAccessProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Publishers is for administrators' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'You’re signed in as 墨轩 (@moxuan), a reviewer. An administrator can grant you access.',
    );
    expect(screen.getByRole('link', { name: 'Back to the Review desk' }))
      .toHaveAttribute('href', '/workshop/review');
    expect(screen.queryByRole('link', { name: 'Return to creation center' })).not.toBeInTheDocument();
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
    expect(screen.getByRole('heading', { name: 'Administration couldn’t load' }))
      .toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
  });
});
