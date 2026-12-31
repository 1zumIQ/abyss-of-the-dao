/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { SWRConfig, useSWRConfig, type SWRConfiguration } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { workshopShellMessages } from '@daoyuan/workshop-client/testing/messages';

import type {
  ReviewDecisionsTransportV1,
  ReviewPublicationTaskV1,
  ReviewQueueTransportV1,
} from '@daoyuan/review/domain';

import {
  reviewClientMessages as clientMessages,
  reviewMessages as uiMessages,
} from '@daoyuan/review/testing/messages';

import { MobileShell } from '@daoyuan/ui/mobile-shell';

import { messages } from './messages';
import { QueueData, type ReviewDeskQuery } from './QueueData';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => (
  translate(messages, 'en', key, parameters)
);
const tu = (key: keyof typeof uiMessages.en, parameters?: MessageParameters) => (
  translate(uiMessages, 'en', key, parameters)
);
const tc = (key: keyof typeof clientMessages.en, parameters?: MessageParameters) => (
  translate(clientMessages, 'en', key, parameters)
);
const shell = (key: keyof typeof workshopShellMessages.en, parameters?: MessageParameters) => (
  translate(workshopShellMessages, 'en', key, parameters)
);

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));

vi.mock('next/link', () => ({
  default: ({
    children,
    prefetch: _prefetch,
    replace: _replace,
    scroll: _scroll,
    ...props
  }: ComponentProps<'a'> & { prefetch?: boolean | null; replace?: boolean; scroll?: boolean }) => (
    <a {...props}>{children}</a>
  ),
}));
vi.mock('next/navigation', () => ({
  notFound: vi.fn(),
  usePathname: () => '/workshop/review',
  useRouter: () => router,
}));

const queuePath = '/workshop/api/review/submissions';
const operationsPath = '/workshop/api/review/publications';
const decisionsPath = '/workshop/api/review/decisions';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const reviewer = { publisherId: `pub_v1_${'c'.repeat(32)}`, displayName: '墨轩', username: 'moxuan' };
const waiting = {
  view: 'waiting',
  query: { schemaVersion: 1, data: { packageType: 'all', lane: 'all', cursor: null, limit: 30 } },
} as const satisfies ReviewDeskQuery;
const decided = {
  view: 'decided',
  query: { schemaVersion: 1, data: { packageType: 'all', cursor: null, limit: 30 } },
} as const satisfies ReviewDeskQuery;

function queue(
  waitingCount = 0,
  allowedPackageTypes: ReviewQueueTransportV1['allowedPackageTypes'] = ['mod'],
): ReviewQueueTransportV1 {
  return {
    allowedPackageTypes,
    lanes: { waiting: waitingCount, overdue: 0, stale: 0, scripts: 0 },
    items: [],
    unavailable: [],
    nextCursor: null,
  };
}

function task(index: number, status: 'failed' | 'running'): ReviewPublicationTaskV1 {
  const at = '2026-08-20T01:00:00.000Z';
  const identity = {
    releasePublicationId: `01890d57-02d8-7cc1-98a1-12345678900${index}`,
    latestAttemptId: `01890d57-02d8-7cc1-98a1-12345678910${index}`,
    packageId: `mod:${publisherId}.snow`,
    packageType: 'mod' as const,
    version: `1.0.${index}`,
    createdAt: at,
    updatedAt: at,
  };
  return {
    operation: status === 'failed'
      ? {
        ...identity,
        status,
        canRetry: false,
        failure: {
          code: 'PUBLICATION_INFRASTRUCTURE_UNAVAILABLE',
          classification: 'infrastructure',
          retryable: false,
          safeMessage: 'Publication infrastructure is unavailable',
        },
      }
      : { ...identity, status, canRetry: false, failure: null },
    approval: {
      submissionId: `01890d57-02d8-7cc1-98a1-12345678920${index}`,
      displayName: 'Snow',
      publisher: { publisherId, displayName: '白泽', username: 'baize' },
      decidedAt: at,
      reviewer,
    },
  };
}

/** A failed task whose attempt the reviewer may retry. */
function retryableTask(index: number): ReviewPublicationTaskV1 {
  const failed = task(index, 'failed');
  if (failed.operation.status !== 'failed') throw new TypeError('Expected a failed publication task');
  return {
    ...failed,
    operation: {
      ...failed.operation,
      canRetry: true,
      failure: { ...failed.operation.failure, retryable: true },
    },
  };
}

/** `network` rejects the fetch before any response, as an interrupted connection does. */
type Reply = Readonly<{ status: number; body?: unknown }> | 'pending' | 'network';

const requestUrl = (input: RequestInfo | URL) => new URL(
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
  window.location.origin,
);

/** The review API as the browser reaches it, replying by path, or by the whole URL where a reply needs it. */
function serve(replies: Readonly<Record<string, Reply | ((url: URL) => Reply)>>) {
  const fetchStub = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
    const url = requestUrl(input);
    const route = replies[url.pathname];
    const reply = (typeof route === 'function' ? route(url) : route)
      ?? { status: 500, body: { schemaVersion: 1, data: { code: 'UNEXPECTED_REQUEST', message: url.href } } };
    if (reply === 'pending') return new Promise<Response>(() => undefined);
    if (reply === 'network') throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify(reply.body), {
      status: reply.status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchStub);
  return fetchStub;
}
const ok = (data: unknown): Reply => ({ status: 200, body: { schemaVersion: 1, data } });
const forbidden: Reply = { status: 403, body: { schemaVersion: 1, data: { code: 'REVIEW_FORBIDDEN', message: 'Private detail' } } };

/** `observe.onError` sees each failed read once SWR has settled it. */
function renderDesk(desk: ReviewDeskQuery, observe: Pick<SWRConfiguration, 'onError'> = {}) {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false, ...observe }}>
      <QueueData desk={desk} />
    </SWRConfig>,
  );
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
/** A desk tab reads its label, then its count. */
const tabName = (label: string, count: string) => new RegExp(`^${escapeRegExp(label)}\\s*${escapeRegExp(count)}$`, 'u');
const deskTabs = () => within(screen.getByRole('navigation', { name: tu('desktabs.reviewDesk') }));

beforeEach(() => {
  window.history.replaceState(null, '', '/workshop/review');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Review desk tabs', () => {
  it('opens on Waiting with its count and keeps the type filter across tabs', async () => {
    serve({ [queuePath]: ok(queue(7)), [operationsPath]: ok({ items: [], nextCursor: null }) });

    renderDesk({ ...waiting, query: { ...waiting.query, data: { ...waiting.query.data, packageType: 'mod' } } });

    expect(screen.getByRole('heading', { level: 1, name: t('reviewqueuedatapage.reviewQueue') })).toBeInTheDocument();
    expect(await deskTabs().findByRole('link', { name: tabName(tu('desktabs.waiting'), '7') }))
      .toHaveAttribute('aria-current', 'page');
    expect(deskTabs().getByRole('link', { name: tu('desktabs.publishing') }))
      .toHaveAttribute('href', '/workshop/review?view=publishing&packageType=mod');
    expect(deskTabs().getByRole('link', { name: tabName(tu('desktabs.decided'), tu('desktabs.lastThirtyDays')) }))
      .toHaveAttribute('href', '/workshop/review?view=decided&packageType=mod');
  });

  it.each([
    [['mod'], false],
    [['mod', 'dlc'], true],
  ] as const)('filters the current lane by the types the viewer reviews, for %j', async (allowedTypes, hasDlc) => {
    serve({ [queuePath]: ok(queue(1, [...allowedTypes])), [operationsPath]: ok({ items: [], nextCursor: null }) });

    renderDesk({ ...waiting, query: { ...waiting.query, data: { ...waiting.query.data, lane: 'scripts' } } });

    const filters = within(await screen.findByRole('group', { name: tu('reviewqueue.type') }));
    expect(filters.getByRole('link', { name: tu('typelabels.communityMod') }))
      .toHaveAttribute('href', '/workshop/review?packageType=mod&lane=scripts');
    const dlc = filters.queryByRole('link', { name: tu('typelabels.officialDlc') });
    if (hasDlc) expect(dlc).toHaveAttribute('href', '/workshop/review?packageType=dlc&lane=scripts');
    else expect(dlc).not.toBeInTheDocument();
  });

  it('offers the tabs and the type filter in the phone menu and names the shown list', async () => {
    serve({ [queuePath]: ok(queue(7, ['mod', 'dlc'])), [operationsPath]: ok({ items: [task(1, 'failed')], nextCursor: null }) });
    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}>
        <MobileShell linkComponent={(props) => <a {...props} />} tabs={[]} title="Workshop">
          <QueueData desk={{ ...waiting, query: { ...waiting.query, data: { ...waiting.query.data, packageType: 'mod' } } }} />
        </MobileShell>
      </SWRConfig>,
    );
    const failed = tu('desktabs.failedCount', { count: '1' });
    await deskTabs().findByRole('link', { name: tabName(tu('desktabs.publishing'), failed) });
    expect(screen.getByText(`${tu('desktabs.waiting')} · ${tu('typelabels.communityMod')}`))
      .toBeInTheDocument();
    // The menu is named by the administration frame's catalog, which its package keeps private.
    const openMenu = async () => {
      fireEvent.pointerDown(screen.getByRole('button', { name: 'Administration navigation and settings' }), { button: 0 });
      return within(await screen.findByRole('menu'));
    };

    fireEvent.click((await openMenu()).getByRole('menuitem', { name: `${tu('desktabs.publishing')} ${failed}` }));
    expect(router.push).toHaveBeenCalledWith('/workshop/review?view=publishing&packageType=mod');

    fireEvent.click((await openMenu()).getByRole('menuitem', { name: tu('typelabels.officialDlc') }));
    expect(router.replace).toHaveBeenCalledWith('/workshop/review?packageType=dlc', { scroll: false });
  });

  it('counts failed publishing tasks on the Publishing tab from the other tabs', async () => {
    serve({
      [queuePath]: ok(queue()),
      [operationsPath]: ok({ items: [task(1, 'failed'), task(2, 'running'), task(3, 'failed')], nextCursor: null }),
    });

    renderDesk(waiting);

    expect(await deskTabs().findByRole('link', {
      name: tabName(tu('desktabs.publishing'), tu('desktabs.failedCount', { count: '2' })),
    })).toBeInTheDocument();
  });

  it('leaves the failed count out when the publishing read fails', async () => {
    serve({ [queuePath]: ok(queue()), [operationsPath]: forbidden });
    let failedRead = (): void => undefined;
    const publishingReadFailed = new Promise<void>((resolve) => { failedRead = resolve; });

    renderDesk(waiting, { onError: () => { failedRead(); } });

    await act(() => publishingReadFailed);
    expect(deskTabs().getByRole('link', { name: tu('desktabs.publishing') })).toBeInTheDocument();
  });
});

describe('Review desk frame', () => {
  it.each([
    ['Waiting', waiting, queuePath, t('reviewqueuedatapage.loadingPendingSubmissions')],
    ['Publishing', { view: 'publishing', packageType: 'all' }, operationsPath, t('reviewqueuedatapage.loadingPublicationTasks')],
    ['Decided', decided, decisionsPath, t('reviewqueuedatapage.loadingRecentDecisions')],
  ] as const)('loads the %s tab in one status inside the desk frame, with the tabs kept', (_tab, desk, path, status) => {
    serve({ [path]: 'pending' });

    renderDesk(desk);

    expect(screen.getByRole('heading', { level: 1, name: t('reviewqueuedatapage.reviewQueue') })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: tu('desktabs.reviewDesk') })).toBeVisible();
    expect(screen.getByRole('status', { name: status })).toBeInTheDocument();
    expect(screen.getAllByRole('heading')).toHaveLength(1);
  });

  it('keeps an access failure inside the desk frame', async () => {
    serve({ [queuePath]: forbidden });

    renderDesk(waiting);

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByRole('heading', { name: tc('reviewdatafailure.thisAccountDoesNotHaveReviewPermissions') }))
      .toBeVisible();
    // The rail landmark is named by the administration frame's catalog, which its package keeps private.
    expect(screen.getByRole('navigation', { name: 'Administration navigation' })).toBeVisible();
    expect(screen.getByRole('heading', { level: 1, name: t('reviewqueuedatapage.reviewQueue') })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: tu('desktabs.reviewDesk') })).not.toBeInTheDocument();
  });
});

describe('Review desk Waiting read interrupted before a response', () => {
  // #1088: the queue GET rejected before response headers, with no status.
  it('offers a retry on a first load and lists the queue once it works', async () => {
    let attempts = 0;
    serve({
      [queuePath]: () => (++attempts === 1 ? 'network' : ok(queue(3))),
      [operationsPath]: ok({ items: [], nextCursor: null }),
    });

    renderDesk(waiting);

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByRole('heading', { name: shell('failurestate.couldNotLoad', { page: t('reviewqueuedatapage.reviewQueue') }) })).toBeVisible();
    fireEvent.click(within(alert).getByRole('button', { name: shell('failurestate.tryAgain') }));

    expect(await deskTabs().findByRole('link', { name: tabName(tu('desktabs.waiting'), '3') })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(attempts).toBe(2);
  });

  it('keeps the shown queue with actions paused when a refresh fails, then resumes on retry', async () => {
    let reply: Reply = ok(queue(7));
    let attempts = 0;
    serve({
      [queuePath]: () => { attempts += 1; return reply; },
      [operationsPath]: ok({ items: [], nextCursor: null }),
    });
    let revalidate: ReturnType<typeof useSWRConfig>['mutate'] | null = null;
    function Revalidator() {
      revalidate = useSWRConfig().mutate;
      return null;
    }
    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}>
        <Revalidator />
        <QueueData desk={waiting} />
      </SWRConfig>,
    );
    expect(await deskTabs().findByRole('link', { name: tabName(tu('desktabs.waiting'), '7') })).toBeVisible();

    reply = 'network';
    await act(async () => { await revalidate?.(() => true); });

    const description = tc('reviewstaledata.thisRefreshFailedClaimingDecisionsAndPublicationRetriesAre');
    const note = await screen.findByText(description, { exact: false });
    // The last queue stays readable, its count included, while its actions pause.
    expect(deskTabs().getByRole('link', { name: tabName(tu('desktabs.waiting'), '7') })).toBeVisible();
    expect(screen.getByRole('group', { name: tc('reviewstaledata.outdatedReviewDataActionsPaused') })).toBeDisabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    reply = ok(queue(8));
    const attemptsBeforeRetry = attempts;
    fireEvent.click(within(note.closest<HTMLElement>('.c-workshop-note')!).getByRole('button', { name: shell('stalenote.retry') }));

    expect(await deskTabs().findByRole('link', { name: tabName(tu('desktabs.waiting'), '8') })).toBeVisible();
    await waitFor(() => expect(screen.queryByText(description, { exact: false })).not.toBeInTheDocument());
    expect(attempts).toBe(attemptsBeforeRetry + 1);
  });
});

describe('Review desk Publishing retry', () => {
  const retried = retryableTask(1);
  const attemptsPath = `${operationsPath}/${retried.operation.releasePublicationId}/attempts`;
  const receipt = ok({
    releasePublicationId: retried.operation.releasePublicationId,
    attemptId: '01890d57-02d8-7cc1-98a1-123456789a04',
    changed: true,
  });

  /** The task-list reads sent after the retry's POST. */
  function operationsReadsAfterRetry(fetchStub: ReturnType<typeof serve>): URL[] {
    const requests = fetchStub.mock.calls.map(([input, init]) => ({
      url: requestUrl(input),
      method: init?.method ?? 'GET',
    }));
    const retry = requests.findIndex(({ method }) => method === 'POST');
    if (retry === -1) return [];
    return requests.slice(retry + 1)
      .filter(({ url, method }) => method === 'GET' && url.pathname === operationsPath)
      .map(({ url }) => url);
  }

  async function retryRow(fetchStub: ReturnType<typeof serve>) {
    fireEvent.click(await screen.findByRole('button', {
      name: tc('publicationretry.retryPublicationOf', {
        value1: `${retried.approval.displayName} v${retried.operation.version}`,
      }),
    }));
    fireEvent.click(screen.getByRole('button', {
      name: tc('publicationretryconfirmationpolicy.confirmPublicationRetry'),
    }));
    expect(await screen.findByText(tc('publicationretry.publicationRetryRegistered'))).toBeVisible();
    // Both refreshes are dispatched together, so a second read is already recorded by now.
    await waitFor(() => expect(operationsReadsAfterRetry(fetchStub)).not.toHaveLength(0));
  }

  const running = task(2, 'running');
  const pages = [
    ['the shown first page', false],
    ['a later page', true],
  ] as const;

  /** The Publishing list: the retried task on the first page, or on the page after another task. */
  function publishingList(later: boolean) {
    return (url: URL) => (!later || url.searchParams.has('cursor')
      ? ok({ items: [retried], nextCursor: null })
      : ok({
        items: [running],
        nextCursor: { updatedAt: running.operation.updatedAt, releasePublicationId: running.operation.releasePublicationId },
      }));
  }

  async function openPublishing(later: boolean) {
    renderDesk({ view: 'publishing', packageType: 'all' });
    if (later) fireEvent.click(await screen.findByRole('button', { name: shell('pagerlabels.nextPage') }));
  }

  it.each(pages)('a retry on %s reloads that page once', async (_page, later) => {
    const fetchStub = serve({ [operationsPath]: publishingList(later), [attemptsPath]: receipt });
    await openPublishing(later);

    await retryRow(fetchStub);

    expect(operationsReadsAfterRetry(fetchStub).map((url) => url.searchParams.has('cursor')))
      .toEqual([later]);
  });

  it.each(pages)('a retry whose reload of %s fails stays registered over the older list', async (_page, later) => {
    let registered = false;
    const unavailable: Reply = {
      status: 503,
      body: { schemaVersion: 1, data: { code: 'REVIEW_INFRASTRUCTURE_FAILED', message: 'Private detail' } },
    };
    const list = publishingList(later);
    const fetchStub = serve({
      [operationsPath]: (url) => (registered ? unavailable : list(url)),
      [attemptsPath]: () => {
        registered = true;
        return receipt;
      },
    });
    await openPublishing(later);

    await retryRow(fetchStub);

    expect(await screen.findByText(tc('publicationretry.theLatestStateCouldNotBeLoadedReloadOnly', {
      value1: tc('publicationretry.retryRegisteredPublicationContinuesFromCurrentProgress'),
    }))).toBeVisible();
    expect(fetchStub.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
  });
});

describe('Review desk Decided tab', () => {
  const decisions: ReviewDecisionsTransportV1 = {
    allowedPackageTypes: ['mod', 'dlc'],
    items: [{
      decisionId: '01890d57-02d8-7cc1-98a1-123456789a01',
      submissionId: '01890d57-02d8-7cc1-98a1-123456789a02',
      packageId: `mod:${publisherId}.snow`,
      packageType: 'mod',
      version: '1.3.0',
      displayName: '灵兽图鉴',
      publisher: { publisherId, displayName: '白泽', username: 'baize' },
      outcome: 'rejected',
      decidedAt: '2026-07-19T00:00:00.000Z',
      reviewer,
    }],
    unavailable: [],
    nextCursor: null,
  };

  beforeEach(() => {
    serve({ [decisionsPath]: ok(decisions), [operationsPath]: ok({ items: [], nextCursor: null }) });
  });

  it('lists recent decisions with their outcome and reviewer', async () => {
    renderDesk(decided);

    const row = await screen.findByRole('row', { name: /灵兽图鉴/u });
    expect(within(row).getByText(tu('reviewdecisions.rejected'))).toBeVisible();
    expect(within(row).getByText('墨轩')).toBeVisible();
    expect(within(row).getByText('@moxuan')).toBeVisible();
    expect(within(row).getByRole('link', { name: tu('reviewdecisions.openDecisionOf', { value1: '灵兽图鉴 v1.3.0' }) }))
      .toHaveAttribute('href', '/workshop/review/submissions/01890d57-02d8-7cc1-98a1-123456789a02');
  });

  it('names an unverifiable decision by its submission ID without opening it', async () => {
    const unavailableSubmission = '01890d57-02d8-7cc1-98a1-123456789a03';
    serve({
      [decisionsPath]: ok({
        ...decisions,
        unavailable: [{
          decisionId: '01890d57-02d8-7cc1-98a1-123456789a04',
          submissionId: unavailableSubmission,
          decidedAt: '2026-07-18T00:00:00.000Z',
        }],
      }),
      [operationsPath]: ok({ items: [], nextCursor: null }),
    });
    renderDesk(decided);

    await screen.findByRole('row', { name: /灵兽图鉴/u });
    const notice = screen.getByText(tu('desklist.unavailableRow', { count: 1 })).closest('section')!;
    expect(within(notice).getByText(unavailableSubmission)).toBeVisible();
    expect(within(notice).queryByRole('link')).not.toBeInTheDocument();
  });

  it('marks the Decided tab current and filters by the types the viewer reviews', async () => {
    renderDesk(decided);

    await screen.findByRole('row', { name: /灵兽图鉴/u });
    expect(deskTabs().getByRole('link', { name: tabName(tu('desktabs.decided'), tu('desktabs.lastThirtyDays')) }))
      .toHaveAttribute('aria-current', 'page');
    expect(within(screen.getByRole('group', { name: tu('reviewqueue.type') }))
      .getByRole('link', { name: tu('typelabels.officialDlc') }))
      .toHaveAttribute('href', '/workshop/review?view=decided&packageType=dlc');
  });
});
