/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { authSessionResponseCodec } from '@daoyuan/auth/contracts';
import { workshopAdministrationNavigationResponseCodec, type WorkshopAdministrationNavigationViewV1 } from '@daoyuan/workshop-administration/domain';
import { useWorkshopDataReload, WorkshopDataProvider } from '@daoyuan/workshop-client/data';
import { WorkshopBrowserAuthProvider } from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';
import { workshopShellMessages } from '@daoyuan/workshop-client/testing/messages';
import {
  workshopPackageGovernanceResponseCodec,
  type ListWorkshopPackageGovernanceQueryV1,
  type WorkshopPackageGovernanceReadModelV1,
} from '@daoyuan/workshop-governance/moderation/domain';

import { messages as workMessages } from '../work-messages';
import { messages as navigationMessages } from '../navigation-messages';
import { AdministrationNavigationData } from './AdministrationNavigationData';
import { administrationDataKeys } from './keys';
import { messages } from './messages';
import { PackagesData } from './PackagesData';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const tWork = (key: keyof typeof workMessages.en, parameters?: MessageParameters) =>
  translate(workMessages, 'en', key, parameters);
const tShell = (key: keyof typeof workshopShellMessages.en) => translate(workshopShellMessages, 'en', key);
const NEXT_PAGE = tShell('pagerlabels.nextPage');
const PREVIOUS_PAGE = tShell('pagerlabels.previousPage');
const RETRY = tShell('stalenote.retry');
const rail = () => screen.getByRole('navigation', {
  name: translate(navigationMessages, 'en', 'administrationtabs.administrationNavigation'),
});
const works = translate(navigationMessages, 'en', 'managementNavigationDestinations.works');

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('next/link', () => ({
  default: ({ prefetch: _prefetch, replace: _replace, scroll: _scroll, ...props }: ComponentProps<'a'> & {
    prefetch?: boolean | null;
    replace?: boolean;
    scroll?: boolean;
  }) => <a {...props} />,
}));

const title = '青云宗扩展';
const nextCursor = {
  firstPublishedAt: '2026-07-19T00:00:00.000Z',
  packageId: 'dlc:daoyuan.snow',
};
const firstPage: WorkshopPackageGovernanceReadModelV1 = {
  items: [{
    packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39501',
    packageId: `mod:pub_v1_${'a'.repeat(32)}.azure_cloud_sect`,
    packageType: 'mod',
    title,
    publisherDisplayName: '清风',
    firstPublishedAt: '2026-03-18T04:00:00.000Z',
    latestVersion: '0.9.4',
    releaseCount: 12,
    availability: 'available',
    availabilityRevision: 8,
    availabilityUpdatedAt: '2026-07-20T00:00:00.000Z',
  }],
  nextCursor: null,
};
const query = { search: '', packageType: 'all', deletion: 'all', cursor: null, limit: 50 } as const;

const listed = (page: WorkshopPackageGovernanceReadModelV1 = firstPage) => () => (
  Response.json(workshopPackageGovernanceResponseCodec.encode(page))
);
const unavailable = () => Response.json(
  { schemaVersion: 1, data: { code: 'SERVICE_UNAVAILABLE', message: 'refresh unavailable' } },
  { status: 503 },
);
/** A list read that never answers, as a slow page. */
const pending = () => new Promise<Response>(() => undefined);
const navigationResponse = (
  access: WorkshopAdministrationNavigationViewV1['access'] = 'reviewer',
  destinations: WorkshopAdministrationNavigationViewV1['destinations'] = ['review', 'packages', 'wiki'],
) => Response.json(workshopAdministrationNavigationResponseCodec.encode({
  access, destinations, counts: { pendingReviews: null, stalledCleanup: null, failedWikiRuns: null },
}));

/** Answers the list reads from `responses` in turn, repeating the last; records each read's URL. */
function stubServer(
  responses: readonly (() => Response | Promise<Response>)[],
  navigation: () => Response | Promise<Response> = navigationResponse,
  signedIn = () => true,
) {
  const reads: URL[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), window.location.origin);
    if (url.pathname === '/workshop/api/admin/navigation') return navigation();
    if (url.pathname === '/api/auth/session') {
      return Response.json(authSessionResponseCodec.encode(signedIn() ? {
        authenticated: true, sessionKey: 's'.repeat(24),
        profile: { username: 'snow', displayName: 'Snow', avatarUrl: null },
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      } : { authenticated: false, reason: 'cookie-missing' }));
    }
    expect(url.pathname).toBe('/workshop/api/admin/packages');
    const respond = responses[Math.min(reads.length, responses.length - 1)]!;
    reads.push(url);
    return respond();
  }));
  return reads;
}

/** A revalidation of a scoped read, as focus or a committed command asks for one. */
function Refresh({ resource, label }: Readonly<{ resource: readonly unknown[]; label: string }>) {
  const reload = useWorkshopDataReload();
  return (
    <button onClick={() => { void reload([resource]).catch(() => undefined); }} type="button">
      {label}
    </button>
  );
}

function renderPackages(list: ListWorkshopPackageGovernanceQueryV1 = query) {
  return render(
    <WorkshopBrowserAuthProvider>
      <WorkshopDataProvider scopeKey="admin-session">
        <Refresh label="Refresh list" resource={administrationDataKeys.packages(list)} />
        <Refresh label="Refresh navigation" resource={administrationDataKeys.navigation()} />
        <AdministrationNavigationData><PackagesData query={list} /></AdministrationNavigationData>
      </WorkshopDataProvider>
    </WorkshopBrowserAuthProvider>,
  );
}

const rowMenu = () => screen.getByRole('button', { name: tWork('packagegovernance.moreFor', { title }) });
const searchBox = () => screen.getByRole('searchbox', { name: t('administrationpackagesdata.searchWorks') });

/** The note a failed refresh puts over the list. */
const staleNote = () => screen.queryAllByRole('status')
  .find((status) => status.textContent?.includes(t('administrationstaledata.unlistingIsPaused')));

async function refreshFailed() {
  fireEvent.click(screen.getByRole('button', { name: 'Refresh list' }));
  await waitFor(() => expect(staleNote()).toBeDefined());
}

beforeEach(() => {
  router.replace.mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('PackagesData navigation access', () => {
  it('waits for the packages destination before requesting the list', async () => {
    let grant!: (response: Response) => void;
    const navigation = new Promise<Response>((resolve) => { grant = resolve; });
    const reads = stubServer([listed()], () => navigation);
    renderPackages();

    expect(screen.getByRole('status', { name: t('administrationpackagesdata.loadingWorks') })).toBeVisible();
    expect(within(rail()).queryAllByRole('link')).toHaveLength(0);
    expect(reads).toHaveLength(0);

    grant(navigationResponse());
    expect(await screen.findByRole('table')).toHaveTextContent(title);
    expect(within(rail()).getByRole('link', { name: works })).toHaveAttribute('aria-current', 'page');
  });

  const forbidden = t('administrationdenied.pageIsForReviewersAndAdministrators', { page: works });
  const deniedStates = [
    ['signed out', () => new Response(null, { status: 401 }), false, tShell('failurestate.signInToManageTheWorkshop')],
    ['no management access', () => navigationResponse('none', []), true, forbidden],
  ] as const;

  it.each(deniedStates)('shows the access state for %s without reading packages', async (_name, navigation, signedIn, heading) => {
    const reads = stubServer([listed()], navigation, () => signedIn);
    renderPackages();

    expect(await screen.findByRole('heading', { name: heading })).toBeVisible();
    expect(within(rail()).queryAllByRole('link')).toHaveLength(0);
    expect(reads).toHaveLength(0);
  });

  it.each(deniedStates)('withdraws the rail and cached list when navigation changes to %s', async (_name, navigation, signedIn, heading) => {
    let revoked = false;
    const reads = stubServer([listed()], () => revoked ? navigation() : navigationResponse(), () => !revoked || signedIn);
    renderPackages();
    await screen.findByRole('table');

    revoked = true;
    fireEvent.click(screen.getByRole('button', { name: 'Refresh navigation' }));

    expect(await screen.findByRole('heading', { name: heading })).toBeVisible();
    expect(within(rail()).queryAllByRole('link')).toHaveLength(0);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(reads).toHaveLength(1);
  });

  it('requires the packages destination even when another destination is open', async () => {
    const reads = stubServer([listed()], () => navigationResponse('reviewer', ['review']));
    renderPackages();

    expect(await screen.findByRole('heading', { name: forbidden })).toBeVisible();
    expect(within(rail()).getByRole('link')).toHaveAttribute('href', '/workshop/review');
    expect(reads).toHaveLength(0);
  });
});

describe('PackagesData while a refresh fails', () => {
  it('keeps the list readable, says unlisting is paused and pauses the row actions', async () => {
    stubServer([listed(), unavailable]);
    renderPackages();
    await screen.findByRole('table');

    await refreshFailed();

    // The note says what is paused, never the server's own message.
    expect(staleNote()).not.toHaveTextContent('refresh unavailable');
    expect(within(screen.getByRole('table')).getByText(title)).toBeInTheDocument();
    expect(rowMenu()).toBeDisabled();
  });

  it('keeps the search being typed', async () => {
    stubServer([listed(), unavailable]);
    renderPackages();
    await screen.findByRole('table');
    fireEvent.change(searchBox(), { target: { value: '保留筛选' } });

    await refreshFailed();

    expect(searchBox()).toHaveValue('保留筛选');
  });

  it('resumes the row actions once a retry reloads the list', async () => {
    stubServer([listed(), unavailable, listed()]);
    renderPackages();
    await screen.findByRole('table');
    fireEvent.change(searchBox(), { target: { value: '保留筛选' } });
    await refreshFailed();

    fireEvent.click(screen.getByRole('button', { name: RETRY }));

    await waitFor(() => expect(rowMenu()).toBeEnabled());
    expect(staleNote()).toBeUndefined();
    expect(searchBox()).toHaveValue('保留筛选');
  });
});

describe('PackagesData list frame', () => {
  it('names the order and page size beside the pager', async () => {
    stubServer([listed()]);
    renderPackages();

    expect(await screen.findByText(t('administrationpackagesdata.newestFirstPerPage', { count: 50 })))
      .toBeInTheDocument();
  });

  it('reads and shows the search the URL holds', async () => {
    const reads = stubServer([listed()]);
    renderPackages({ ...query, search: '雪' });

    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(reads[0]?.searchParams.get('q')).toBe('雪');
    expect(searchBox()).toHaveValue('雪');
  });
});

describe('PackagesData cursor paging', () => {
  it('reads the next page from its cursor and records it in the address', async () => {
    const replaceState = vi.spyOn(window.history, 'replaceState');
    const reads = stubServer([listed({ ...firstPage, nextCursor }), listed()]);
    renderPackages();
    await screen.findByRole('table');

    fireEvent.click(screen.getByRole('button', { name: NEXT_PAGE }));

    await waitFor(() => expect(reads).toHaveLength(2));
    expect(Object.fromEntries(reads[1]!.searchParams)).toMatchObject({
      cursorFirstPublishedAt: nextCursor.firstPublishedAt,
      cursorPackageId: nextCursor.packageId,
    });
    expect(replaceState).toHaveBeenLastCalledWith(
      window.history.state,
      '',
      expect.stringContaining('/workshop/admin/packages?cursorFirstPublishedAt='),
    );
  });

  it('goes back to the first page without a cursor', async () => {
    stubServer([listed({ ...firstPage, nextCursor }), listed()]);
    renderPackages();
    await screen.findByRole('table');
    fireEvent.click(screen.getByRole('button', { name: NEXT_PAGE }));
    await waitFor(() => expect(screen.getByRole('button', { name: PREVIOUS_PAGE })).toBeEnabled());

    fireEvent.click(screen.getByRole('button', { name: PREVIOUS_PAGE }));

    await waitFor(() => expect(window.location.search).not.toContain('cursorFirstPublishedAt'));
  });

  it('keeps the pager mounted and pending while the next page is read', async () => {
    stubServer([listed({ ...firstPage, nextCursor }), pending]);
    renderPackages();
    await screen.findByRole('table');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: NEXT_PAGE }));
    });

    expect(screen.getByRole('button', { name: PREVIOUS_PAGE })).toBeDisabled();
    expect(screen.getByRole('button', { name: NEXT_PAGE })).toBeDisabled();
  });
});
