/** @vitest-environment jsdom */
import type { BrowserAuthFacade, BrowserAuthSnapshot } from '@daoyuan/auth/browser';
import { translate } from '@daoyuan/i18n/core';
import { DataScopeBridge } from '@daoyuan/workshop-client/shell/DataScopeBridge';
import { WorkshopBrowserAuthProvider } from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsTestingAdapter, type OnUrlUpdateFunction } from 'nuqs/adapters/testing';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createUnprovisionedAuthoringDashboardPage,
  workshopAuthoringDashboardQuerySchemaV1,
  type WorkshopAuthoringDashboardPageV1,
  type WorkshopAuthoringDashboardQueryV1,
} from '@daoyuan/editor/authoring/domain/dashboard-page';
import type { AuthoringDashboardInitialState } from '@daoyuan/editor/authoring/domain/dashboard-initial-state';

import { AuthoringDashboardData } from './AuthoringDashboardData';
import { messages } from './messages';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
}));
vi.mock('next/link', () => ({
  default: ({ prefetch: _prefetch, ...props }: ComponentProps<'a'> & { prefetch?: boolean | null }) => <a {...props} />,
  useLinkStatus: () => ({ pending: false }),
}));
// The window virtualizer wraps TanStack's layout measurement; jsdom has no layout,
// so the real one renders no rows. Inactive, the list renders every row statically.
vi.mock('@daoyuan/ui/window-virtualizer', () => ({
  useAppRouterWindowVirtualizer: () => ({
    isActive: false,
    virtualItems: [],
    totalSize: 0,
    virtualizer: { measureElement: vi.fn() },
  }),
}));

const t = (key: keyof typeof messages.en) => translate(messages, 'en', key);
const sessionKey = 'session';

function page(
  query: WorkshopAuthoringDashboardQueryV1,
  name: string,
): WorkshopAuthoringDashboardPageV1 {
  const result = createUnprovisionedAuthoringDashboardPage();
  return {
    ...result,
    permissions: { canCreateMod: true, canCreateDlc: true },
    counts: { ...result.counts, mutableDraftCount: 3 },
    query,
    packages: [{
      packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39003',
      packageId: 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow',
      packageType: 'mod', createdByProfileId: null, slug: 'snow', displayName: name,
      stage: 'draft', version: '1.0.0', isReadOnly: false, removedAt: null,
      latestRelease: null, thumbnailPreview: null, latestRejection: null, actions: [],
      lastChangedAt: '2026-07-20T01:00:00.000Z',
    }],
    pagination: { totalCount: 1 },
  };
}

const mineQuery = workshopAuthoringDashboardQuerySchemaV1.parse({});
const ssrMine: AuthoringDashboardInitialState = { kind: 'ready', sessionKey, dashboard: page(mineQuery, 'My SSR MOD') };

/** In-memory dashboard API: each ownership scope has one work; reads can be held or refused. */
function createDashboardServer() {
  const names = { mine: 'My refreshed MOD', others: 'Other author MOD' };
  const name = (ownership: 'mine' | 'others') => auth.snapshot.session?.sessionKey === sessionKey
    ? names[ownership]
    : `${auth.snapshot.session?.sessionKey}: ${names[ownership]}`;
  /** The query parameters of every read, as the browser sent them. */
  const reads: Record<string, string>[] = [];
  const holds = new Map<'mine' | 'others', Promise<void>>();
  let refusal: number | null = null;
  let deletions = 0;

  const fetchStub = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost');
    if (init?.method === 'DELETE') {
      deletions += 1;
      return Response.json({
        schemaVersion: 1,
        data: { packageRecordId: url.pathname.split('/').at(-1), releasedSlug: false, reclaimedDraftBytes: 0, cleanupBatchIds: [] },
      });
    }
    if (url.pathname !== '/workshop/api/authoring/dashboard/packages') {
      throw new Error(`Unhandled request ${url.pathname}`);
    }
    const parameters = Object.fromEntries(url.searchParams);
    reads.push(parameters);
    const query = workshopAuthoringDashboardQuerySchemaV1.parse(parameters);
    const response = refusal === null
      ? Response.json({ schemaVersion: 1, data: page(query, name(query.ownership)) })
      : Response.json({ schemaVersion: 1, data: { code: 'FORBIDDEN', message: 'Access revoked' } }, { status: refusal });
    const hold = holds.get(query.ownership);
    if (hold) {
      holds.delete(query.ownership);
      await hold;
    }
    return response;
  });

  return {
    fetch: fetchStub,
    reads,
    refuse(status: number) { refusal = status; },
    recover() { refusal = null; },
    get deletions() { return deletions; },
    /** Delays the next read of `ownership` until the returned release is called. */
    hold(ownership: 'mine' | 'others') {
      let release!: () => void;
      holds.set(ownership, new Promise<void>((resolve) => { release = resolve; }));
      return () => act(async () => { release(); });
    },
  };
}

const sessionSnapshot = (key: string): BrowserAuthSnapshot => ({
  status: 'authenticated',
  sessionRevision: 1,
  consumerAuthorizations: [],
  flow: { generation: 0, phase: 'idle' },
  session: { sessionKey: key } as NonNullable<BrowserAuthSnapshot['session']>,
});

/** The snapshot of a page load before the browser's first session answer. */
const unconfirmedSnapshot: BrowserAuthSnapshot = {
  status: 'loading',
  sessionRevision: 0,
  consumerAuthorizations: [],
  flow: { generation: 0, phase: 'idle' },
};

/** The signed-in session the auth facade reports; `signInAs` replaces it. */
const auth = {
  snapshot: sessionSnapshot(sessionKey),
  listeners: new Set<() => void>(),
  signInAs(key: string) {
    act(() => {
      auth.snapshot = sessionSnapshot(key);
      for (const listener of auth.listeners) listener();
    });
  },
};

function signedInFacade(): BrowserAuthFacade {
  return {
    start: () => undefined,
    stop: () => undefined,
    setSurface: () => undefined,
    loadSession: async () => ({ kind: 'authenticated' }),
    subscribe: (listener: () => void) => {
      auth.listeners.add(listener);
      return () => auth.listeners.delete(listener);
    },
    subscribeLoginResults: () => () => undefined,
    subscribeSessionChanges: () => () => undefined,
    getSnapshot: () => auth.snapshot,
  } as unknown as BrowserAuthFacade;
}

let server: ReturnType<typeof createDashboardServer>;

function mount(
  initial: AuthoringDashboardInitialState,
  url: Readonly<{ searchParams?: string; onUrlUpdate?: OnUrlUpdateFunction }> = {},
) {
  // The adapter's default reset runs on every render and can abort a pending
  // URL update while notifying the mounted dashboard.
  return render(<NuqsTestingAdapter hasMemory resetUrlUpdateQueueOnMount={false} searchParams={url.searchParams} onUrlUpdate={url.onUrlUpdate}>
    <WorkshopBrowserAuthProvider createFacade={signedInFacade}>
      <DataScopeBridge initialSessionKey={initial.sessionKey}>
        <AuthoringDashboardData initial={initial} />
      </DataScopeBridge>
    </WorkshopBrowserAuthProvider>
  </NuqsTestingAdapter>);
}

const stats = () => screen.getByRole('group', { name: t('dashboardoverview.selectAStatisticToFilterYourWorks') });
const newWork = () => screen.getByRole('button', { name: t('dashboardcreateaction.newWork') });
const switchTo = (key: 'authoringdashboard.otherAuthors' | 'authoringdashboard.myWorks') => {
  fireEvent.click(screen.getByRole('button', { name: t(key) }));
};

beforeEach(() => {
  auth.snapshot = sessionSnapshot(sessionKey);
  auth.listeners.clear();
  server = createDashboardServer();
  vi.stubGlobal('fetch', server.fetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Dashboard query changes with the real SWR cache', () => {
  it('shows the server-rendered page without reading it again', async () => {
    mount(ssrMine);

    expect(await screen.findByRole('heading', { name: 'My SSR MOD' })).toBeInTheDocument();
    expect(server.reads).toEqual([]);
  });

  it('does not read the server-rendered page again when the browser confirms its session', async () => {
    auth.snapshot = unconfirmedSnapshot;
    mount(ssrMine);
    await screen.findByRole('heading', { name: 'My SSR MOD' });

    auth.signInAs(sessionKey);
    // SWR sends the read of a rotated key in the next animation frame.
    await act(() => new Promise<void>((resolve) => { window.requestAnimationFrame(() => resolve()); }));

    expect(screen.getByRole('heading', { name: 'My SSR MOD' })).toBeInTheDocument();
    expect(server.reads).toEqual([]);
  });

  it('hides the previous ownership rows and counts until the new scope loads', async () => {
    const release = server.hold('others');
    mount(ssrMine);
    await screen.findByRole('heading', { name: 'My SSR MOD' });

    switchTo('authoringdashboard.otherAuthors');

    expect(screen.queryByRole('heading', { name: 'My SSR MOD' })).not.toBeInTheDocument();
    expect(stats()).toHaveAttribute('aria-busy', 'true');
    expect(within(stats()).getByRole('button', { name: /^Drafting/u })).not.toHaveTextContent('3');

    await release();
    expect(await screen.findByRole('heading', { name: 'Other author MOD' })).toBeInTheDocument();
    expect(stats()).toHaveAttribute('aria-busy', 'false');
  });

  it('keeps counts and creation while a same-scope filter loads', async () => {
    const release = server.hold('mine');
    mount(ssrMine);
    await screen.findByRole('heading', { name: 'My SSR MOD' });

    fireEvent.click(within(stats()).getByRole('button', { name: /^Drafting/u }));

    expect(await screen.findByText(t('authoringdashboarddata.loadingYourWorks'))).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'My SSR MOD' })).not.toBeInTheDocument();
    expect(within(stats()).getByRole('button', { name: /^Drafting/u })).toHaveTextContent('3');
    expect(newWork()).toBeEnabled();

    await release();
    expect(await screen.findByRole('heading', { name: 'My refreshed MOD' })).toBeInTheDocument();
  });

  it('never shows the previous session’s rows after another account signs in', async () => {
    const release = server.hold('mine');
    mount(ssrMine);
    await screen.findByRole('heading', { name: 'My SSR MOD' });

    auth.signInAs('other-session');

    expect(screen.queryByRole('heading', { name: 'My SSR MOD' })).not.toBeInTheDocument();
    await release();
    expect(await screen.findByRole('heading', { name: 'other-session: My refreshed MOD' })).toBeInTheDocument();
  });

  it('keeps a search being typed when the browser confirms the server-rendered session', async () => {
    auth.snapshot = unconfirmedSnapshot;
    mount(ssrMine);
    const search = await screen.findByRole('searchbox', { name: t('authoringdashboard.searchWorks') });
    search.focus();
    fireEvent.change(search, { target: { value: 'snow' } });

    auth.signInAs(sessionKey);

    const confirmed = screen.getByRole('searchbox', { name: t('authoringdashboard.searchWorks') });
    expect(confirmed).toHaveValue('snow');
    expect(confirmed).toHaveFocus();
    await waitFor(() => expect(server.reads).toContainEqual(expect.objectContaining({ query: 'snow' })));
  });

  it('reads equivalent searches once', async () => {
    mount(ssrMine, { searchParams: '?query=%20Cafe%CC%81' });
    await screen.findByRole('heading', { name: 'My refreshed MOD' });

    fireEvent.change(screen.getByRole('searchbox', { name: t('authoringdashboard.searchWorks') }), {
      target: { value: 'Caf\u00e9 ' },
    });
    await act(() => new Promise((resolve) => { setTimeout(resolve, 300); }));

    expect(server.reads).toEqual([expect.objectContaining({ query: 'Caf\u00e9' })]);
  });

  it('returns from other authors to a fresh page of the author’s own works', async () => {
    mount(ssrMine);
    await screen.findByRole('heading', { name: 'My SSR MOD' });
    switchTo('authoringdashboard.otherAuthors');
    await screen.findByRole('heading', { name: 'Other author MOD' });

    switchTo('authoringdashboard.myWorks');

    expect(await screen.findByRole('heading', { name: 'My refreshed MOD' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Other author MOD' })).not.toBeInTheDocument();
    await waitFor(() => expect(newWork()).toBeEnabled());
  });

  it('keeps a committed deletion and retries only the list read that failed', async () => {
    const user = userEvent.setup();
    mount(ssrMine);
    await user.click(await screen.findByRole('button', { name: /My SSR MOD/u }));
    await user.click(screen.getByRole('menuitem', { name: t('dashboardpackageactions.deleteWork') }));
    server.refuse(503);

    await user.click(within(await screen.findByRole('dialog'))
      .getByRole('button', { name: t('dashboardpackageactions.confirmDeletion') }));

    const row = await screen.findByText(t('dashboardpackageactions.theWorkWasDeletedButTheWorkListCould'));
    expect(row).toBeInTheDocument();
    server.recover();
    await user.click(await screen.findByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('heading', { name: 'My refreshed MOD' })).toBeInTheDocument();
    expect(server.deletions).toBe(1);
  });

  it('withdraws cached rows when authority is rejected', async () => {
    mount(ssrMine);
    await screen.findByRole('heading', { name: 'My SSR MOD' });
    server.refuse(403);

    switchTo('authoringdashboard.otherAuthors');

    expect(await screen.findByRole('alert'))
      .toHaveTextContent(t('authoringdashboarddata.thisAccountDoesNotHaveCreationPermissions'));
    expect(screen.queryByRole('heading', { name: 'My SSR MOD' })).not.toBeInTheDocument();
  });

  it('keeps the list query in the URL so returning to the dashboard restores it', async () => {
    const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();
    mount(ssrMine, { onUrlUpdate });

    switchTo('authoringdashboard.otherAuthors');

    await waitFor(() => expect(onUrlUpdate).toHaveBeenLastCalledWith(expect.objectContaining({
      queryString: '?ownership=others',
      options: expect.objectContaining({ history: 'replace' }),
    })));
  });

  it('reads the list query back from the URL, ignoring malformed values', async () => {
    mount(ssrMine, { searchParams: '?ownership=others&query=snow%20&stat=drafts&offset=40&sort=bogus' });

    expect(await screen.findByRole('heading', { name: 'Other author MOD' })).toBeInTheDocument();
    expect(server.reads.at(-1)).toMatchObject({
      ownership: 'others',
      query: 'snow',
      stat: 'drafts',
      offset: '40',
      sort: 'updated',
    });
  });
});
