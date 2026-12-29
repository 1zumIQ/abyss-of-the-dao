/** @vitest-environment jsdom */

import { stubNavigationHistory } from '@daoyuan/config/testing/next-navigation';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkshopDataError } from '@daoyuan/workshop-client/data';
import { workshopShellMessages } from '@daoyuan/workshop-client/testing/messages';
import type { WorkshopAdministrationNavigationViewV1 } from '@daoyuan/workshop-administration/domain';

import { messages as sharedMessages } from '../shared-messages';

import {
  ManagementNavigationAccessProvider,
  ManagementPage,
} from '../administration-navigation';
import {
  AdministrationDataFailure,
  AdministrationDataState,
  type AdministrationMissingRecord,
} from './AdministrationDataState';
import { messages } from './messages';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const tShared = (key: keyof typeof sharedMessages.en) =>
  translate(sharedMessages, 'en', key);
const tShell = (key: keyof typeof workshopShellMessages.en, parameters?: MessageParameters) =>
  translate(workshopShellMessages, 'en', key, parameters);
/** The section the shell's failure states name. */
const scope = () => t('administrationdatafailure.administration');
const TRY_AGAIN = tShell('failurestate.tryAgain');

const mocks = vi.hoisted(() => ({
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
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const missingWork: AdministrationMissingRecord = {
  title: t('administrationmissing.workTitle'),
  requested: '019b1022-8a8e-7a86-96e8-3d458ac39601',
  back: {
    href: '/workshop/admin/packages',
    label: t('administrationmissing.backToWorks'),
    list: t('administrationmissing.works'),
  },
};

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
      error: new WorkshopDataError('http-status', '没有权限', 403),
    });

    expect(screen.getByRole('heading', { name: t('administrationdenied.thisPageIsForAdministrators') }))
      .toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Unlist package' }))
      .not.toBeInTheDocument();
  });

  it('replaces missing data with a retryable failure', () => {
    const mutate = vi.fn(async () => undefined);
    renderDataState({
      data: undefined,
      error: new WorkshopDataError('http-status', '暂不可用', 503),
      mutate,
    });

    const alert = screen.getByRole('alert');
    expect(within(alert).getByRole('heading', {
      level: 2,
      name: tShell('failurestate.couldNotLoad', { page: scope() }),
    })).toBeInTheDocument();
    fireEvent.click(within(alert).getByRole('button', { name: TRY_AGAIN }));
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  it('keeps a missing record inside the frame with the way back to its list', () => {
    renderDataState({
      data: undefined,
      error: new WorkshopDataError('http-status', '不存在', 404),
    }, missingWork);

    const crumbs = screen.getByRole('navigation', { name: tShared('administrationdetail.breadcrumb') });
    expect(within(crumbs).getByRole('link', { name: t('administrationmissing.works') }))
      .toHaveAttribute('href', '/workshop/admin/packages');
    expect(within(crumbs).getByRole('listitem', { current: 'page' }))
      .toHaveTextContent(t('administrationmissing.notFound'));
  });

  it('names the missing record with the way back to its list', () => {
    renderDataState({
      data: undefined,
      error: new WorkshopDataError('http-status', '不存在', 404),
    }, missingWork);

    const alert = screen.getByRole('alert');
    expect(within(alert).getByRole('heading', { level: 1, name: t('administrationmissing.workTitle') }))
      .toBeInTheDocument();
    expect(within(alert).getByRole('link', { name: t('administrationmissing.backToWorks') }))
      .toHaveAttribute('href', '/workshop/admin/packages');
  });

  it.each([missingWork.back.list, missingWork.back.label])('returns to the filtered list via %s', (name) => {
    const go = stubNavigationHistory([
      '/workshop/admin/packages?q=sect',
      `/workshop/admin/packages/${missingWork.requested}`,
    ]);
    renderDataState({
      data: undefined,
      error: new WorkshopDataError('http-status', 'Missing', 404),
    }, missingWork);

    fireEvent.click(screen.getByRole('link', { name }));

    expect(go).toHaveBeenCalledWith(-1);
  });

  it('names the requested ID without offering to copy it', () => {
    renderDataState({
      data: undefined,
      error: new WorkshopDataError('http-status', '不存在', 404),
    }, missingWork);

    const alert = screen.getByRole('alert');
    expect(within(alert).getByText(t('administrationmissing.requested'))).toBeInTheDocument();
    expect(within(alert).getByTitle(missingWork.requested)).toBeInTheDocument();
    expect(within(alert).queryByRole('button')).not.toBeInTheDocument();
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
        error={new WorkshopDataError('http-status', '没有权限', 403)}
        reset={vi.fn()}
        returnTo="/workshop/admin/packages"
      />,
    );

    const alert = screen.getByRole('alert');
    expect(within(alert).getByRole('heading', { name: t('administrationdenied.thisPageIsForAdministrators') }))
      .toBeInTheDocument();
    expect(alert).toHaveTextContent(t('administrationdenied.anAdministratorCanGrantThisAccountAccess'));
    expect(within(alert).queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument();
    expect(within(alert).getByRole('link', { name: t('administrationdatafailure.returnToCreationCenter') }))
      .toHaveAttribute('href', '/workshop/dashboard');
    expect(within(alert).getByRole('link', { name: t('administrationdatafailure.returnToPublicDirectory') }))
      .toHaveAttribute('href', '/workshop');
  });

  it('keeps login recovery for an unauthenticated request', () => {
    render(
      <AdministrationDataFailure
        error={new WorkshopDataError('http-status', '请先登录', 401)}
        reset={vi.fn()}
        returnTo="/workshop/admin/packages"
      />,
    );

    const alert = screen.getByRole('alert');
    expect(within(alert).getByRole('heading', { name: tShell('failurestate.signInToManageTheWorkshop') }))
      .toBeInTheDocument();
    // The sign-in state names this section.
    expect(alert).toHaveTextContent(tShell('failurestate.needsADiscordSignIn', { scope: scope() }));
    expect(within(alert).getByRole('button', { name: 'Sign in' })).toBeEnabled();
    expect(within(alert).queryByRole('button', { name: TRY_AGAIN })).not.toBeInTheDocument();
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
            error={new WorkshopDataError('http-status', '没有权限', 403)}
            reset={vi.fn()}
            returnTo="/workshop/admin/publishers"
          />
        </ManagementPage>
      </ManagementNavigationAccessProvider>,
    );

    const alert = screen.getByRole('alert');
    expect(within(alert).getByRole('heading', {
      name: t('administrationdenied.pageIsForAdministrators', {
        page: tShared('managementNavigationDestinations.publishers'),
      }),
    })).toBeInTheDocument();
    // The interpolated account and its role are the behaviour here.
    expect(alert).toHaveTextContent(
      t('administrationdenied.signedInAsReviewer', { name: '墨轩', username: 'moxuan' }),
    );
    expect(within(alert).getByRole('link', { name: t('administrationdenied.backToTheReviewDesk') }))
      .toHaveAttribute('href', '/workshop/review');
    expect(within(alert).queryByRole('link', { name: t('administrationdatafailure.returnToCreationCenter') }))
      .not.toBeInTheDocument();
  });

  it('presents a missing collection endpoint as a service failure', () => {
    render(
      <AdministrationDataFailure
        error={new WorkshopDataError('http-status', '不存在', 404)}
        reset={vi.fn()}
        returnTo="/workshop/admin/packages"
      />,
    );

    const alert = screen.getByRole('alert');
    expect(within(alert).getByRole('heading', { name: tShell('failurestate.couldNotLoad', { page: scope() }) }))
      .toBeInTheDocument();
    expect(within(alert).getByRole('button', { name: TRY_AGAIN })).toBeEnabled();
  });
});
