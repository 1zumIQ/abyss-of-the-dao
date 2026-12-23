// @vitest-environment jsdom

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { useState } from 'react';

import { translate, type MessageParameters } from '@daoyuan/i18n/core';

import type { WorkshopAuthoringDashboardPackageV1, WorkshopAuthoringDashboardV1 } from '@daoyuan/editor/authoring/domain';
import { createUnprovisionedAuthoringDashboard } from '@daoyuan/editor/authoring/domain';
import { DEFAULT_AUTHORING_DASHBOARD_QUERY, type WorkshopAuthoringDashboardQueryV1 } from '@daoyuan/editor/authoring/domain/dashboard-page';

import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';
import { messages as authoringMessages } from '../messages';
import { messages } from './messages';

const navigation = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => navigation,
}));
vi.mock('next/link', () => ({
  default: ({
    children,
    prefetch: _prefetch,
    ...props
  }: ComponentProps<'a'> & { prefetch?: boolean | null }) => (
    <a {...props}>{children}</a>
  ),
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

// SWR's mutate resolves even when a revalidation fetch fails, so a failed list
// refresh after a committed deletion cannot be produced through the network.
// This lets one test reach that branch; every other test uses SWR unchanged.
const projection = vi.hoisted(() => ({ refreshFails: false }));
vi.mock('swr', async (importOriginal) => {
  const actual = await importOriginal<typeof import('swr')>();
  return {
    ...actual,
    useSWRConfig: () => {
      const config = actual.useSWRConfig();
      return projection.refreshFails
        ? { ...config, mutate: () => Promise.reject(new Error('offline')) }
        : config;
    },
  };
});

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const authoring = (key: keyof typeof authoringMessages.en) =>
  translate(authoringMessages, 'en', key);

let AuthoringDashboard: typeof import('./AuthoringDashboard').AuthoringDashboard;
let hasTransientDashboardStage:
  typeof import('./AuthoringDashboard').hasTransientDashboardStage;
let authoringDashboardRefreshInterval:
  typeof import('./AuthoringDashboard').authoringDashboardRefreshInterval;

/** A loaded page of `dashboard`'s rows, or a loading one. */
type DashboardHarnessProps = Readonly<{
  dashboard: WorkshopAuthoringDashboardV1;
  actionsDisabled?: boolean;
  query?: WorkshopAuthoringDashboardQueryV1;
  onQueryChange?: (next: WorkshopAuthoringDashboardQueryV1) => void;
  totalCount?: number;
  modCount?: number;
  isLoading?: boolean;
}>;

const clock = installEffectTestClock();

function DashboardHarness(props: DashboardHarnessProps) {
  const [localQuery, setLocalQuery] = useState(props.query ?? DEFAULT_AUTHORING_DASHBOARD_QUERY);
  const query = props.query ?? localQuery;
  const onQueryChange = (next: WorkshopAuthoringDashboardQueryV1) => {
    if (!props.query) setLocalQuery(next);
    props.onQueryChange?.(next);
  };
  const { dashboard } = props;
  return <clock.Provider>
    <AuthoringDashboard
      dashboard={dashboard}
      counts={{ ...dashboard.counts, modCount: props.modCount ?? dashboard.counts.ownedModCount }}
      list={props.isLoading ? null : {
        packages: dashboard.packages,
        totalCount: props.totalCount ?? dashboard.packages.length,
      }}
      actionsDisabled={props.actionsDisabled}
      query={query}
      onQueryChange={onQueryChange}
    />
  </clock.Provider>;
}

/** The search waits this long after the last keystroke before it changes the server query. */
const SEARCH_DEBOUNCE_MS = 250;

beforeAll(async () => {
  ({
    AuthoringDashboard,
    authoringDashboardRefreshInterval,
    hasTransientDashboardStage,
  } = await import('./AuthoringDashboard'));
});

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39003';
const packageId = 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow';
const draftId = '019b1022-8a8e-7a86-96e8-3d458ac39004';
const submissionId = '019b1022-8a8e-7a86-96e8-3d458ac39006';
const nextDraftId = '019b1022-8a8e-7a86-96e8-3d458ac3900a';
const revisionCasToken = `rejection_cas_v1_${'a'.repeat(43)}`;
const uuidV7Pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const latestRelease = {
  releaseId: '019b1022-8a8e-7a86-96e8-3d458ac39008',
  version: '1.0.0',
  publishedAt: '2026-07-18T00:00:00.000Z',
};

function dashboardPackage(
  overrides: Partial<WorkshopAuthoringDashboardPackageV1>,
): WorkshopAuthoringDashboardPackageV1 {
  return {
    packageRecordId,
    packageId,
    packageType: 'mod',
    createdByProfileId: null,
    slug: 'snow',
    displayName: '雪景增强',
    stage: 'draft',
    version: '1.0.0',
    isReadOnly: false,
    removedAt: null,
    latestRelease: null,
    latestRejection: null,
    thumbnailPreview: null,
    actions: [{ kind: 'edit', draftId }],
    lastChangedAt: '2026-07-19T01:00:00.000Z',
    ...overrides,
  };
}

const officialDlc = dashboardPackage({
  packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39005',
  packageId: 'dlc:daoyuan.official',
  packageType: 'dlc',
  slug: 'official',
  displayName: '官方扩展',
});

function dashboardOf(...packages: WorkshopAuthoringDashboardPackageV1[]) {
  return { ...createUnprovisionedAuthoringDashboard(), packages };
}

const publishedPackage = dashboardPackage({
  stage: 'published',
  isReadOnly: true,
  latestRelease,
  actions: [{ kind: 'next_version', packageRecordId }],
});
const rejectedPackage = dashboardPackage({
  stage: 'rejected',
  isReadOnly: true,
  latestRejection: { reasonExcerpt: '简介需要补充安装说明。', decidedAt: '2026-07-18T01:00:00.000Z' },
  actions: [{ kind: 'revise', submissionId }],
});

type PackageRoute = 'nextVersion' | 'rejection' | 'revision' | 'deletePackage';
const packageRoutes: ReadonlyArray<readonly [PackageRoute, string, RegExp]> = [
  ['nextVersion', 'POST', /^\/workshop\/api\/authoring\/packages\/[^/]+\/next-version$/u],
  ['rejection', 'GET', /^\/workshop\/api\/authoring\/submissions\/[^/]+\/rejection$/u],
  ['revision', 'POST', /^\/workshop\/api\/authoring\/submissions\/[^/]+\/revision$/u],
  ['deletePackage', 'DELETE', /^\/workshop\/api\/authoring\/packages\/[^/]+$/u],
];

/** In-memory authoring package API behind `fetch`: drafts it creates and packages it deletes. */
function createPackageServer() {
  const deleted = new Set<string>();
  const failures = new Map<PackageRoute, Readonly<{ status: number; code: string; failureId: string }>>();
  const holds = new Map<PackageRoute, Promise<void>>();
  const writes: Array<Readonly<{ route: PackageRoute; path: string; data: unknown }>> = [];
  const envelope = (data: unknown) => Response.json({ schemaVersion: 1, data });

  function apply(route: PackageRoute, path: string): Response {
    const id = path.split('/').at(route === 'deletePackage' ? -1 : -2)!;
    switch (route) {
      case 'nextVersion':
        return envelope({
          packageRecordId: id,
          packageId,
          workItemId: '019b1022-8a8e-7a86-96e8-3d458ac3900c',
          draftId: nextDraftId,
          revision: 0,
          baseReleaseId: latestRelease.releaseId,
          baseVersion: latestRelease.version,
        });
      case 'rejection':
        return envelope({ revisionCasToken });
      case 'revision':
        return envelope({ draftId: nextDraftId });
      case 'deletePackage':
        deleted.add(id);
        return envelope({ packageRecordId: id, releasedSlug: false, reclaimedDraftBytes: 0, cleanupBatchIds: [] });
    }
  }

  const fetchStub = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), 'http://localhost').pathname;
    const method = init?.method ?? 'GET';
    const match = packageRoutes.find(([, routeMethod, pattern]) => routeMethod === method && pattern.test(path));
    if (!match) throw new Error(`Unhandled request ${method} ${path}`);
    const [route] = match;
    if (method !== 'GET') {
      writes.push({ route, path, data: typeof init?.body === 'string' ? JSON.parse(init.body).data : undefined });
    }
    const failure = failures.get(route);
    const response = failure
      ? Response.json(
          { schemaVersion: 1, data: { code: failure.code, message: 'private detail' } },
          { status: failure.status, headers: { 'X-Workshop-Failure-Id': failure.failureId } },
        )
      : apply(route, path);
    const hold = holds.get(route);
    if (hold) {
      holds.delete(route);
      await hold;
    }
    return response;
  });

  return {
    fetch: fetchStub,
    isDeleted: (id: string) => deleted.has(id),
    fail(route: PackageRoute, failure: Readonly<{ status: number; code: string; failureId: string }>) {
      failures.set(route, failure);
    },
    /** Delays the next response on `route` until the returned release is called. */
    hold(route: PackageRoute) {
      let release!: () => void;
      holds.set(route, new Promise<void>((resolve) => { release = resolve; }));
      return () => act(async () => { release(); });
    },
    writesTo(route: PackageRoute) {
      return writes.filter((write) => write.route === route);
    },
  };
}

let server: ReturnType<typeof createPackageServer>;

beforeEach(() => {
  navigation.push.mockReset();
  navigation.refresh.mockReset();
  projection.refreshFails = false;
  server = createPackageServer();
  vi.stubGlobal('fetch', server.fetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const searchBox = () => screen.getByRole('searchbox', { name: t('authoringdashboard.searchWorks') });
const moreActions = (name: string) => screen.getByRole('button', {
  name: t('dashboardpackageactions.moreActionsFor', { value1: name }),
});
const filtersButton = () => screen.getByRole('button', { name: new RegExp(`^${t('filtersAndSorting2')}`, 'u') });
/** Row names; `hidden` reads them while an open menu hides the page from assistive technology. */
const rowNames = (hidden = false) => screen.getAllByRole('heading', { level: 3, hidden })
  .map((heading) => heading.textContent);

async function openMenu(trigger: HTMLElement) {
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  await screen.findByRole('menu');
}

async function openDeleteDialog() {
  await openMenu(moreActions('雪景增强'));
  fireEvent.click(screen.getByRole('menuitem', { name: t('dashboardpackageactions.deleteWork') }));
  return screen.findByRole('dialog', { name: t('deleteWork2') });
}

describe('authoringDashboardRefreshInterval', () => {
  // The 30-second cadence is a server-load contract: each poll reloads every
  // Draft and pending Submission payload, so it must not drift back to 5 seconds.
  it.each(['validating', 'approved', 'publishing'] as const)(
    'polls every 30 seconds while a package is in the %s machine stage',
    (stage) => {
      const dashboard = dashboardOf(dashboardPackage({ stage }));

      expect(hasTransientDashboardStage(dashboard)).toBe(true);
      expect(authoringDashboardRefreshInterval(dashboard)).toBe(30_000);
    },
  );

  it.each([
    ['a stable dashboard', dashboardOf(dashboardPackage({ stage: 'draft' }))],
    ['an absent response', undefined],
  ] as const)('does not poll %s', (_label, dashboard) => {
    expect(authoringDashboardRefreshInterval(dashboard)).toBe(0);
  });
});

describe('AuthoringDashboard rows', () => {
  it('links an editable package to its draft editor', () => {
    render(<DashboardHarness dashboard={dashboardOf(dashboardPackage({}))} />);

    expect(screen.getByRole('link', { name: t('actionLabels.continueEditing') }))
      .toHaveAttribute('href', `/workshop/drafts/${draftId}/basic`);
  });

  it('reports used asset storage on the usage meter', () => {
    const dashboard = dashboardOf(dashboardPackage({}));
    const usage = { ...dashboard.usage, privateBlobUsedBytes: 13 * 1024 * 1024 };
    render(<DashboardHarness dashboard={{ ...dashboard, usage }} />);

    expect(screen.getByRole('progressbar', { name: t('dashboardoverview.assetStorage') }))
      .toHaveAttribute('aria-valuenow', String(usage.privateBlobUsedBytes));
  });

  it('updates a retained row’s relative time when the dashboard re-renders', async () => {
    // The virtual clock starts at the Unix epoch.
    await clock.advance(Date.parse('2026-07-19T12:00:00.000Z'));
    const minutesAgo = (count: number) => new Intl.RelativeTimeFormat('en-US').format(-count, 'minute');
    render(<DashboardHarness dashboard={dashboardOf(dashboardPackage({ lastChangedAt: '2026-07-19T11:59:00.000Z' }))} />);
    expect(screen.getByText(minutesAgo(1))).toBeInTheDocument();

    await clock.advance('1 minute');
    fireEvent.change(searchBox(), { target: { value: '雪景' } });

    expect(screen.getByText(minutesAgo(2))).toBeInTheDocument();
  });

  it('shows changed server content for a retained row', () => {
    const item = dashboardPackage({});
    const view = render(<DashboardHarness dashboard={dashboardOf(item)} />);

    view.rerender(<DashboardHarness dashboard={dashboardOf({ ...item, displayName: '雪景更新', version: '2.0.0' })} />);

    expect(screen.getByRole('heading', { name: '雪景更新' })).toBeInTheDocument();
    expect(screen.getByText('v2.0.0')).toBeInTheDocument();
    expect(moreActions('雪景更新')).toBeEnabled();
  });

  it('renders the current version thumbnail through the authenticated preview path', () => {
    const assetId = 'asset_019b1022-8a8e-7a86-96e8-3d458ac3900f';
    const contentVersion = 'f'.repeat(64);
    render(<DashboardHarness dashboard={dashboardOf(dashboardPackage({
      thumbnailPreview: { kind: 'draft_asset', draftId, assetId, contentVersion },
    }))} />);

    // The cover is decorative (aria-hidden), so only its empty alt text finds it.
    const image = screen.getByAltText('');
    const expected = `/workshop/api/drafts/${draftId}/assets/${assetId}/preview/${contentVersion}`;
    expect(new URL(image.getAttribute('src')!, window.location.href).href)
      .toBe(new URL(expected, window.location.href).href);
    expect(image).not.toHaveAttribute('srcset');
  });

  it('renders removed packages when the server returns the removed stage page', () => {
    const removed = dashboardPackage({
      packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39007',
      packageId: 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.gone',
      slug: 'gone',
      displayName: '被移除的作品',
      stage: 'removed',
      removedAt: '2026-07-19T03:00:00.000Z',
      isReadOnly: true,
      actions: [],
      latestRelease,
    });
    render(<DashboardHarness
      dashboard={dashboardOf(dashboardPackage({}), removed)}
      query={{ ...DEFAULT_AUTHORING_DASHBOARD_QUERY, stage: 'removed' }}
    />);

    expect(screen.getByRole('heading', { name: '被移除的作品' })).toBeInTheDocument();
  });

  it('copies a package ID from its row', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    render(<DashboardHarness dashboard={dashboardOf(dashboardPackage({}))} />);

    fireEvent.click(screen.getByRole('button', { name: t('dashboardpackagerow.copyPackageIdentifier') }));

    expect(await screen.findByRole('button', { name: authoring('copytextbutton.copied') })).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(packageId);
  });

  it('renders the empty state with creation and directory links', () => {
    render(<DashboardHarness dashboard={createUnprovisionedAuthoringDashboard()} />);

    expect(screen.getByRole('link', { name: t('authoringdashboard.createYourFirstMod') }))
      .toHaveAttribute('href', '/workshop/create');
    expect(screen.getByRole('link', { name: t('authoringdashboard.browsePublicDirectory') }))
      .toHaveAttribute('href', '/workshop');
  });
});

describe('AuthoringDashboard server queries', () => {
  const twoPackages = () => dashboardOf(dashboardPackage({}), officialDlc);

  it('sends a selected stat as a reset server query and marks it pressed', () => {
    const onQueryChange = vi.fn();
    render(<DashboardHarness dashboard={twoPackages()} onQueryChange={onQueryChange} />);
    const stats = within(screen.getByRole('group', { name: t('dashboardoverview.selectAStatisticToFilterYourWorks') }));

    // The MOD and DLC stat labels are product literals, not catalog copy.
    const dlc = stats.getByRole('button', { name: /DLC/u });
    fireEvent.click(dlc);

    expect(dlc).toHaveAttribute('aria-pressed', 'true');
    expect(onQueryChange).toHaveBeenLastCalledWith(expect.objectContaining({ stat: 'dlc', offset: 0 }));
    expect(rowNames()).toEqual(['雪景增强', '官方扩展']);
  });

  it('waits a quarter second after typing before it sends the search', async () => {
    const onQueryChange = vi.fn();
    render(<DashboardHarness dashboard={twoPackages()} onQueryChange={onQueryChange} />);
    fireEvent.change(searchBox(), { target: { value: 'snow' } });

    await clock.advance(SEARCH_DEBOUNCE_MS - 1);
    expect(onQueryChange).not.toHaveBeenCalled();

    await clock.advance(1);
    expect(onQueryChange).toHaveBeenCalledOnce();
  });

  it.each([
    ['sortCopy.byName', 'updated', 'name'],
    ['sortCopy.recentlyUpdated', 'name', 'updated'],
  ] as const)('sends %s as a reset server query without reordering the returned page', async (label, from, sort) => {
    const onQueryChange = vi.fn();
    render(<DashboardHarness
      onQueryChange={onQueryChange}
      dashboard={dashboardOf(
        dashboardPackage({ displayName: 'Zinnia', lastChangedAt: '2026-07-20T01:00:00.000Z' }),
        { ...officialDlc, displayName: 'Aster' },
      )}
      query={{ ...DEFAULT_AUTHORING_DASHBOARD_QUERY, sort: from, offset: 40 }}
    />);

    await openMenu(filtersButton());
    fireEvent.click(screen.getByRole('menuitemradio', { name: t(label) }));
    fireEvent.click(screen.getByRole('menuitem', { name: t('dashboardfiltermenu.done') }));

    expect(onQueryChange).toHaveBeenLastCalledWith(expect.objectContaining({ sort, offset: 0 }));
    expect(rowNames()).toEqual(['Zinnia', 'Aster']);
  });

  it('keeps focus and the latest text while rapid search edits settle into one query', async () => {
    const onQueryChange = vi.fn();
    render(<DashboardHarness dashboard={twoPackages()} onQueryChange={onQueryChange} />);
    const search = searchBox();
    search.focus();

    act(() => {
      fireEvent.change(search, { target: { value: 'Zinnia' } });
      fireEvent.change(search, { target: { value: 'missing' } });
      fireEvent.change(search, { target: { value: 'Aster' } });
    });

    expect(search).toHaveValue('Aster');
    expect(search).toHaveFocus();
    await clock.advance(SEARCH_DEBOUNCE_MS);
    expect(onQueryChange).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ query: 'Aster', offset: 0 }));
  });

  it('keeps the returned rows and focus for a search that matches nothing locally', async () => {
    const onQueryChange = vi.fn();
    render(<DashboardHarness dashboard={twoPackages()} onQueryChange={onQueryChange} />);
    const search = searchBox();
    search.focus();

    fireEvent.change(search, { target: { value: 'missing' } });
    await clock.advance(SEARCH_DEBOUNCE_MS);

    expect(onQueryChange).toHaveBeenLastCalledWith(expect.objectContaining({ query: 'missing', offset: 0 }));
    expect(search).toHaveFocus();
    expect(rowNames()).toEqual(['雪景增强', '官方扩展']);
  });

  it('sends a compact filter selection and names it on the trigger without hiding returned rows', async () => {
    const onQueryChange = vi.fn();
    render(<DashboardHarness dashboard={twoPackages()} onQueryChange={onQueryChange} />);
    const trigger = filtersButton();

    await openMenu(trigger);
    fireEvent.click(screen.getByRole('menuitemradio', { name: t('dashboardpackagerow.officialDlc') }));

    expect(onQueryChange).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'dlc', offset: 0 }));
    expect(trigger).toHaveAccessibleName(new RegExp(t('dashboardfiltermenu.filtersAndSorting', {
      value1: t('dashboardpackagerow.officialDlc'),
    }), 'u'));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(rowNames(true)).toEqual(['雪景增强', '官方扩展']);
  });
});

describe('AuthoringDashboard overview and menu filters', () => {
  // `hidden` reaches the overview while the open menu hides the page from assistive technology.
  const statButton = (name: RegExp) => within(screen.getByRole('group', {
    name: t('dashboardoverview.selectAStatisticToFilterYourWorks'),
    hidden: true,
  })).getByRole('button', { name, hidden: true });

  it('clears a stat the menu contradicts and keeps a compatible one', async () => {
    render(<DashboardHarness dashboard={dashboardOf(dashboardPackage({}), officialDlc)} />);
    fireEvent.click(statButton(/^DLC/u));
    await openMenu(filtersButton());

    fireEvent.click(screen.getByRole('menuitemradio', { name: 'MOD' }));
    expect(statButton(/^DLC/u)).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(statButton(/^MOD/u));
    expect(statButton(/^MOD/u)).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('menuitemradio', { name: 'MOD', hidden: true })).toHaveAttribute('aria-checked', 'true');
  });

  it('resets the overview stat with the menu filters', async () => {
    const onQueryChange = vi.fn();
    render(<DashboardHarness dashboard={dashboardOf(dashboardPackage({}))} onQueryChange={onQueryChange} />);
    fireEvent.click(statButton(/^MOD/u));
    await openMenu(filtersButton());

    fireEvent.click(screen.getByRole('menuitem', { name: t('dashboardfiltermenu.resetConditions') }));

    expect(onQueryChange).toHaveBeenLastCalledWith(DEFAULT_AUTHORING_DASHBOARD_QUERY);
  });
});

describe('AuthoringDashboard pagination', () => {
  const secondPage: WorkshopAuthoringDashboardQueryV1 = {
    ownership: 'mine', query: '', type: 'all', stage: 'all', sort: 'updated', stat: 'all', offset: 40, limit: 40,
  };
  const lastPage = { ...secondPage, offset: 80 };
  const dashboard = dashboardOf(dashboardPackage({}));

  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  });

  it('shows the current server page of the total', () => {
    render(<DashboardHarness dashboard={dashboard} query={secondPage} totalCount={81} />);

    expect(screen.getByText(t('authoringdashboard.pageCount', { value1: '2', value2: '3' }))).toBeInTheDocument();
  });

  it.each([
    ['authoringdashboard.nextPage', secondPage, lastPage],
    ['authoringdashboard.previousPage', lastPage, secondPage],
  ] as const)('requests the adjacent page with %s', (label, query, expected) => {
    const onQueryChange = vi.fn();
    render(<DashboardHarness dashboard={dashboard} query={query} totalCount={81} onQueryChange={onQueryChange} />);

    fireEvent.click(screen.getByRole('button', { name: t(label) }));

    expect(onQueryChange).toHaveBeenLastCalledWith(expected);
  });

  it('disables Next page on the last page', () => {
    render(<DashboardHarness dashboard={dashboard} query={lastPage} totalCount={81} />);

    expect(screen.getByRole('button', { name: t('authoringdashboard.nextPage') })).toBeDisabled();
  });

  // The total belongs to the page being loaded, so navigation waits for it.
  it('hides page navigation while a page is loading', () => {
    render(<DashboardHarness dashboard={dashboard} query={secondPage} isLoading />);

    expect(screen.queryByRole('navigation', { name: t('authoringdashboard.workPages') })).not.toBeInTheDocument();
  });
});

describe('AuthoringDashboard package actions', () => {
  it('opens package actions in an accessible portal menu', async () => {
    render(<DashboardHarness dashboard={dashboardOf(dashboardPackage({}))} />);
    const trigger = moreActions('雪景增强');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await openMenu(trigger);

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menuitem', { name: t('dashboardpackageactions.viewPublicPageNotYetPublished') }))
      .toHaveAttribute('aria-disabled', 'true');
  });

  it('closes an open delete confirmation when actions become disabled', async () => {
    const dashboard = dashboardOf(dashboardPackage({}));
    const view = render(<DashboardHarness dashboard={dashboard} />);
    await openDeleteDialog();

    view.rerender(<DashboardHarness actionsDisabled dashboard={dashboard} />);

    expect(screen.queryByRole('dialog', { name: t('deleteWork2') })).not.toBeInTheDocument();
    expect(moreActions('雪景增强')).toBeDisabled();
  });

  it('keeps a stale-closed delete confirmation closed and the search intact on recovery', async () => {
    const dashboard = dashboardOf(dashboardPackage({}));
    const view = render(<DashboardHarness dashboard={dashboard} />);
    fireEvent.change(searchBox(), { target: { value: '雪景' } });
    await openDeleteDialog();
    view.rerender(<DashboardHarness actionsDisabled dashboard={dashboard} />);

    view.rerender(<DashboardHarness dashboard={dashboard} />);

    expect(screen.queryByRole('dialog', { name: t('deleteWork2') })).not.toBeInTheDocument();
    expect(searchBox()).toHaveValue('雪景');
    expect(server.writesTo('deletePackage')).toEqual([]);
  });

  it('deletes the package after confirmation', async () => {
    render(<DashboardHarness dashboard={dashboardOf(dashboardPackage({}))} />);
    const dialog = await openDeleteDialog();

    fireEvent.click(within(dialog).getByRole('button', { name: t('dashboardpackageactions.confirmDeletion') }));

    await waitFor(() => expect(server.isDeleted(packageRecordId)).toBe(true));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: t('deleteWork2') })).not.toBeInTheDocument());
  });

  it.each([
    ['a rejected', rejectedPackage, true],
    ['an awaiting-review', dashboardPackage({ stage: 'awaiting_review', isReadOnly: true, actions: [{ kind: 'review', draftId, submissionId }] }), true],
    ['a published', publishedPackage, false],
    ['an edited, already published', dashboardPackage({ latestRelease }), false],
    // Only DLC managers may change a DLC.
    ['another manager\'s', officialDlc, false],
  ] as const)('offers deletion of %s work as the server allows it', async (_name, item, offered) => {
    render(<DashboardHarness dashboard={dashboardOf(item)} />);
    await openMenu(moreActions(item.displayName));
    expect(screen.queryAllByRole('menuitem', { name: t('dashboardpackageactions.deleteWork') })).toHaveLength(offered ? 1 : 0);
  });

  it('offers no deletion of another author\'s work', async () => {
    render(<DashboardHarness
      dashboard={{ ...dashboardOf(dashboardPackage({})), permissions: { canCreateMod: true, canCreateDlc: true } }}
      query={{ ...DEFAULT_AUTHORING_DASHBOARD_QUERY, ownership: 'others' }}
    />);
    await openMenu(moreActions('雪景增强'));
    expect(screen.queryByRole('menuitem', { name: t('dashboardpackageactions.deleteWork') })).not.toBeInTheDocument();
  });

  describe('an unconfirmed deletion', () => {
    const failureId = '0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10';

    async function deleteUnconfirmed() {
      server.fail('deletePackage', { status: 503, code: 'SERVICE_UNAVAILABLE', failureId });
      render(<DashboardHarness dashboard={dashboardOf(dashboardPackage({}))} />);
      const dialog = await openDeleteDialog();
      fireEvent.click(within(dialog).getByRole('button', { name: t('dashboardpackageactions.confirmDeletion') }));
      return dialog;
    }

    it('says the result could not be confirmed', async () => {
      const dialog = await deleteUnconfirmed();

      expect(await within(dialog).findByRole('alert'))
        .toHaveTextContent(authoring('presentworkshopauthoringfailure.theActionOutcomeIsUnconfirmedReloadTheLatestState'));
    });

    it('keeps the failure ID, outcome and package in the copyable report', async () => {
      const dialog = await deleteUnconfirmed();
      await within(dialog).findByRole('alert');

      const report = within(dialog).getByText(new RegExp(failureId, 'u'));
      expect(report).toHaveTextContent('delete_unpublished_package');
      expect(report).toHaveTextContent('Outcome: unknown');
      expect(report).toHaveTextContent(packageId);
      expect(report).toHaveTextContent('503');
      expect(report).not.toHaveTextContent('private detail');
    });
  });

  it('reports a committed deletion whose list refresh failed as committed', async () => {
    projection.refreshFails = true;
    // The list read that failed is reported beside the committed deletion.
    const reported = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(<DashboardHarness dashboard={dashboardOf(dashboardPackage({}))} />);
    const dialog = await openDeleteDialog();

    fireEvent.click(within(dialog).getByRole('button', { name: t('dashboardpackageactions.confirmDeletion') }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(t('dashboardpackageactions.theWorkWasDeletedButTheWorkListCould'));
    const report = screen.getByText(/delete_unpublished_package/u);
    expect(report).toHaveTextContent('committed');
    expect(report).toHaveTextContent(packageId);
    expect(reported).toHaveBeenCalledOnce();
  });

  describe.each([
    ['a published package', publishedPackage, 'dashboardpackageactions.edit', 'nextVersion'],
    ['a rejected submission', rejectedPackage, 'actionLabels.addressRejection', 'revision'],
  ] as const)('opening a new draft from %s', (_label, item, actionKey, route) => {
    const actionButton = () => screen.getByRole('button', { name: t(actionKey) });

    it('marks the action busy while the draft is created', async () => {
      render(<DashboardHarness dashboard={dashboardOf(item)} />);
      server.hold(route);

      fireEvent.click(actionButton());

      await waitFor(() => expect(server.writesTo(route)).toHaveLength(1));
      expect(actionButton()).toBeDisabled();
      expect(actionButton()).toHaveAttribute('aria-busy', 'true');
    });

    it('opens the created draft and restores the action', async () => {
      render(<DashboardHarness dashboard={dashboardOf(item)} />);

      fireEvent.click(actionButton());

      await waitFor(() => {
        expect(navigation.push).toHaveBeenCalledWith(`/workshop/drafts/${nextDraftId}/basic`);
      });
      expect(actionButton()).toBeEnabled();
    });
  });

  it('requests the next version for the package with a replayable client request ID', async () => {
    render(<DashboardHarness dashboard={dashboardOf(publishedPackage)} />);

    fireEvent.click(screen.getByRole('button', { name: t('dashboardpackageactions.edit') }));

    await waitFor(() => expect(server.writesTo('nextVersion')).toEqual([{
      route: 'nextVersion',
      path: `/workshop/api/authoring/packages/${packageRecordId}/next-version`,
      data: { clientRequestId: expect.stringMatching(uuidV7Pattern) },
    }]));
  });

  it('creates the revision with the rejection’s revision token', async () => {
    render(<DashboardHarness dashboard={dashboardOf(rejectedPackage)} />);

    fireEvent.click(screen.getByRole('button', { name: t('actionLabels.addressRejection') }));

    await waitFor(() => expect(server.writesTo('revision')).toEqual([{
      route: 'revision',
      path: `/workshop/api/authoring/submissions/${submissionId}/revision`,
      data: { revisionCasToken },
    }]));
  });
});

describe('AuthoringDashboard administrator scope', () => {
  const otherAuthorWorkDraftId = '019b1022-8a8e-7a86-96e8-3d458ac39009';
  const adminDashboard = () => ({
    ...createUnprovisionedAuthoringDashboard(),
    permissions: { canCreateMod: true, canCreateDlc: true },
    counts: { ...createUnprovisionedAuthoringDashboard().counts, ownedModCount: 1 },
    packages: [
      dashboardPackage({}),
      dashboardPackage({
        packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39005',
        packageId: 'mod:other.author.work',
        displayName: 'Other author work',
        actions: [{ kind: 'edit', draftId: otherAuthorWorkDraftId }],
      }),
      { ...officialDlc, packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39007', displayName: 'DLC' },
    ],
  });

  it('counts every MOD the administrator manages', () => {
    render(<DashboardHarness dashboard={adminDashboard()} modCount={320} />);

    expect(screen.getByRole('button', { name: /^MOD\s*320$/u })).toBeInTheDocument();
  });

  it('shows administrators the content management entry', () => {
    render(<DashboardHarness dashboard={adminDashboard()} />);

    expect(screen.getByRole('link', { name: t('authoringdashboard.contentManagement') }))
      .toHaveAttribute('href', '/workshop/admin/packages');
  });

  it('keeps the content management entry hidden from ordinary authors', () => {
    render(<DashboardHarness dashboard={createUnprovisionedAuthoringDashboard()} />);

    expect(screen.queryByRole('link', { name: t('authoringdashboard.contentManagement') })).not.toBeInTheDocument();
  });

  it('links another author’s work to its draft editor', () => {
    render(<DashboardHarness dashboard={adminDashboard()} />);

    expect(screen.getAllByRole('link', { name: t('actionLabels.continueEditing') }).map((link) => link.getAttribute('href')))
      .toContain(`/workshop/drafts/${otherAuthorWorkDraftId}/basic`);
  });

  it('offers deletion for the administrator’s own work only', async () => {
    render(<DashboardHarness dashboard={adminDashboard()} />);
    await openMenu(moreActions('雪景增强'));
    expect(screen.getByRole('menuitem', { name: t('dashboardpackageactions.deleteWork') })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });

    fireEvent.click(screen.getByRole('button', { name: t('authoringdashboard.otherAuthors') }));
    await openMenu(moreActions('Other author work'));

    expect(screen.queryByRole('menuitem', { name: t('dashboardpackageactions.deleteWork') })).not.toBeInTheDocument();
  });

  describe('on an empty page', () => {
    const minePage: WorkshopAuthoringDashboardQueryV1 = {
      ownership: 'mine', query: '', type: 'all', stage: 'all', sort: 'updated', stat: 'all', offset: 40, limit: 40,
    };
    const othersPage = { ...minePage, ownership: 'others' as const, offset: 0 };
    const emptyAdmin = () => ({ ...adminDashboard(), packages: [] });

    it('switches to other authors with a reset server query', () => {
      const onQueryChange = vi.fn();
      render(<DashboardHarness dashboard={emptyAdmin()} query={minePage} totalCount={0} onQueryChange={onQueryChange} />);
      const otherAuthors = screen.getByRole('button', { name: t('authoringdashboard.otherAuthors') });
      expect(otherAuthors).toHaveAttribute('aria-pressed', 'false');

      fireEvent.click(otherAuthors);

      expect(onQueryChange).toHaveBeenLastCalledWith(othersPage);
    });

    it('keeps search available and sends it as a reset server query', async () => {
      const onQueryChange = vi.fn();
      render(<DashboardHarness dashboard={emptyAdmin()} query={othersPage} totalCount={0} onQueryChange={onQueryChange} />);

      fireEvent.change(searchBox(), { target: { value: 'specific work' } });
      await clock.advance(SEARCH_DEBOUNCE_MS);

      expect(onQueryChange).toHaveBeenLastCalledWith({ ...othersPage, query: 'specific work', offset: 0 });
    });

    it('clears every condition back to the default query', () => {
      const onQueryChange = vi.fn();
      render(<DashboardHarness
        dashboard={emptyAdmin()}
        query={{ ...othersPage, query: 'specific work' }}
        totalCount={0}
        onQueryChange={onQueryChange}
      />);

      fireEvent.click(screen.getByRole('button', { name: t('authoringdashboard.clearFilters') }));

      expect(onQueryChange).toHaveBeenLastCalledWith({ ...DEFAULT_AUTHORING_DASHBOARD_QUERY });
    });
  });
});
