// @vitest-environment jsdom

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { useState } from 'react';

import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';

import type { WorkshopAuthoringDashboardPackageV1 } from '@daoyuan/editor/authoring/domain';
import { createUnprovisionedAuthoringDashboard } from '@daoyuan/editor/authoring/domain';
import { DEFAULT_AUTHORING_DASHBOARD_QUERY, type WorkshopAuthoringDashboardQueryV1 } from '@daoyuan/editor/authoring/domain/dashboard-page';
import { DraftMutationRequestError } from '../failures';

const navigation = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
}));

const packageApi = vi.hoisted(() => ({
  createNextVersionDraft: vi.fn(),
  createRejectedRevision: vi.fn(),
  deleteUnpublishedPackage: vi.fn(),
  getSubmissionRejection: vi.fn(),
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

vi.mock('../api/packages', () => packageApi);
vi.mock('@daoyuan/ui/window-virtualizer', () => ({
  useAppRouterWindowVirtualizer: () => ({
    isActive: false,
    virtualItems: [],
    totalSize: 0,
    virtualizer: { measureElement: vi.fn() },
  }),
}));

// Lets a test make the dashboard's projection refresh fail after a committed action.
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

let AuthoringDashboard: typeof import('./AuthoringDashboard').AuthoringDashboard;
let hasTransientDashboardStage:
  typeof import('./AuthoringDashboard').hasTransientDashboardStage;
let authoringDashboardRefreshInterval:
  typeof import('./AuthoringDashboard').authoringDashboardRefreshInterval;

type DashboardHarnessProps = Omit<ComponentProps<typeof AuthoringDashboard>,
  'query' | 'onQueryChange' | 'totalCount' | 'modCount'>
  & Partial<Pick<ComponentProps<typeof AuthoringDashboard>,
    'query' | 'onQueryChange' | 'totalCount' | 'modCount'>>;

function DashboardHarness(props: DashboardHarnessProps) {
  const [localQuery, setLocalQuery] = useState(props.query ?? DEFAULT_AUTHORING_DASHBOARD_QUERY);
  const query = props.query ?? localQuery;
  const onQueryChange = (next: WorkshopAuthoringDashboardQueryV1) => {
    if (!props.query) setLocalQuery(next);
    props.onQueryChange?.(next);
  };
  return <AuthoringDashboard
    {...props}
    query={query}
    onQueryChange={onQueryChange}
    totalCount={props.totalCount ?? props.dashboard.packages.length}
    modCount={props.modCount ?? props.dashboard.counts.ownedModCount}
  />;
}

beforeAll(async () => {
  ({
    AuthoringDashboard,
    authoringDashboardRefreshInterval,
    hasTransientDashboardStage,
  } = await import('./AuthoringDashboard'));
});

function dashboardPackage(
  overrides: Partial<WorkshopAuthoringDashboardPackageV1>,
): WorkshopAuthoringDashboardPackageV1 {
  return {
    packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39003',
    packageId: 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow',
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
    actions: [{ kind: 'edit', draftId: '019b1022-8a8e-7a86-96e8-3d458ac39004' }],
    lastChangedAt: '2026-07-19T01:00:00.000Z',
    ...overrides,
  };
}

function deferred<Value>() {
  let resolve!: (value: Value | PromiseLike<Value>) => void;
  const promise = new Promise<Value>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

beforeEach(() => {
  navigation.push.mockReset();
  navigation.refresh.mockReset();
  packageApi.createNextVersionDraft.mockReset();
  packageApi.createRejectedRevision.mockReset();
  packageApi.deleteUnpublishedPackage.mockReset();
  packageApi.getSubmissionRejection.mockReset();
  projection.refreshFails = false;
});

describe('AuthoringDashboard', () => {
  it.each([
    'validating',
    'approved',
    'publishing',
  ] as const)('polls only while a package is in the %s machine stage', (stage) => {
    expect(hasTransientDashboardStage({
      ...createUnprovisionedAuthoringDashboard(),
      packages: [dashboardPackage({ stage })],
    })).toBe(true);
    const interval = authoringDashboardRefreshInterval({
      ...createUnprovisionedAuthoringDashboard(),
      packages: [dashboardPackage({ stage })],
    });
    // Each poll reloads every Draft and pending Submission payload; the cadence
    // is pinned so a future edit cannot silently reintroduce a 5-second reload.
    expect(interval).toBe(30_000);
  });

  it('does not poll a stable dashboard or an absent response', () => {
    const stable = {
      ...createUnprovisionedAuthoringDashboard(),
      packages: [dashboardPackage({ stage: 'draft' })],
    };
    expect(authoringDashboardRefreshInterval(stable)).toBe(0);
    expect(authoringDashboardRefreshInterval(undefined)).toBe(0);
  });

  it('sends overview and debounced search changes to the server query without filtering the returned page locally', async () => {
    const emptyDashboard = createUnprovisionedAuthoringDashboard();
    const dashboard = {
      ...emptyDashboard,
      usage: {
        ...emptyDashboard.usage,
        unpublishedPrivateBlobBytes: 3 * 1024 * 1024,
        privateBlobReservedBytes: 10 * 1024 * 1024,
        privateBlobUsedBytes: 13 * 1024 * 1024,
      },
      packages: [
        dashboardPackage({}),
        dashboardPackage({
          packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39005',
          packageId: 'dlc:daoyuan.official',
          packageType: 'dlc',
          createdByProfileId: '019b1022-8a8e-7a86-96e8-3d458ac39002',
          slug: 'official',
          displayName: '官方扩展',
          stage: 'rejected',
          isReadOnly: true,
          actions: [{ kind: 'revise', submissionId: '019b1022-8a8e-7a86-96e8-3d458ac39006' }],
          latestRejection: {
            reasonExcerpt: '简介需要补充安装说明。',
            decidedAt: '2026-07-18T01:00:00.000Z',
          },
        }),
      ],
    };

    const onQueryChange = vi.fn();
    render(<DashboardHarness dashboard={dashboard} onQueryChange={onQueryChange} />);

    expect(screen.getByRole('link', { name: "Continue editing" })).toHaveAttribute(
      'href',
      '/workshop/drafts/019b1022-8a8e-7a86-96e8-3d458ac39004/basic',
    );
    expect(screen.getByRole('progressbar', { name: "Asset storage" }))
      .toHaveAttribute('aria-valuenow', String(dashboard.usage.privateBlobUsedBytes));

    const stats = within(screen.getByRole('group', { name: "Select a statistic to filter your works" }));
    const dlc = stats.getByRole('button', { name: /DLC/ });
    fireEvent.click(dlc);
    expect(dlc).toHaveAttribute('aria-pressed', 'true');
    expect(onQueryChange).toHaveBeenLastCalledWith(expect.objectContaining({ stat: 'dlc', offset: 0 }));
    expect(screen.getByRole('heading', { name: '雪景增强' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '官方扩展' })).toBeInTheDocument();
    fireEvent.click(dlc);
    fireEvent.change(screen.getByRole('searchbox', { name: "Search works" }), {
      target: { value: 'pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow' },
    });
    await waitFor(() => expect(onQueryChange).toHaveBeenLastCalledWith(expect.objectContaining({
      stat: 'all', query: 'pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow', offset: 0,
    })));
    expect(screen.getByRole('heading', { name: '雪景增强' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '官方扩展' })).toBeInTheDocument();
  });

  it('refreshes retained rows when their relative time or server content changes', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-07-19T12:00:00.000Z'));
      const item = dashboardPackage({ lastChangedAt: '2026-07-19T11:59:00.000Z' });
      const dashboard = { ...createUnprovisionedAuthoringDashboard(), packages: [item] };
      const view = render(<DashboardHarness dashboard={dashboard} />);
      expect(screen.getByText('1 minute ago')).toBeInTheDocument();

      vi.setSystemTime(new Date('2026-07-19T12:01:00.000Z'));
      fireEvent.change(screen.getByRole('searchbox', { name: 'Search works' }), {
        target: { value: '雪景' },
      });
      expect(screen.getByText('2 minutes ago')).toBeInTheDocument();

      view.rerender(<DashboardHarness dashboard={{
        ...dashboard,
        packages: [{ ...item, displayName: '雪景更新', version: '2.0.0' }],
      }} />);
      expect(screen.getByRole('heading', { name: '雪景更新' })).toBeInTheDocument();
      expect(screen.getByText('v2.0.0')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'More actions for 雪景更新' })).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('sends sort and search changes as reset server queries while retaining the returned page', async () => {
    const onQueryChange = vi.fn();
    render(<DashboardHarness onQueryChange={onQueryChange} dashboard={{
      ...createUnprovisionedAuthoringDashboard(),
      packages: [
        dashboardPackage({ displayName: 'Zinnia', lastChangedAt: '2026-07-20T01:00:00.000Z' }),
        dashboardPackage({
          packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39005',
          packageId: 'dlc:daoyuan.aster',
          displayName: 'Aster',
          slug: 'aster',
          packageType: 'dlc',
        }),
      ],
    }} />);
    const names = () => screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent);
    expect(names()).toEqual(['Zinnia', 'Aster']);

    fireEvent.pointerDown(screen.getByRole('button', { name: /^Filters and sorting/ }), { button: 0, ctrlKey: false });
    await flushPendingUpdates();
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'By name' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Done' }));
    expect(names()).toEqual(['Zinnia', 'Aster']);
    expect(onQueryChange).toHaveBeenLastCalledWith(expect.objectContaining({ sort: 'name', offset: 0 }));
    fireEvent.pointerDown(screen.getByRole('button', { name: /^Filters and sorting/ }), { button: 0, ctrlKey: false });
    await flushPendingUpdates();
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Recently updated' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Done' }));
    expect(onQueryChange).toHaveBeenLastCalledWith(expect.objectContaining({ sort: 'updated', offset: 0 }));

    const search = screen.getByRole('searchbox', { name: 'Search works' });
    search.focus();
    act(() => {
      fireEvent.change(search, { target: { value: 'Zinnia' } });
      fireEvent.change(search, { target: { value: 'missing' } });
      fireEvent.change(search, { target: { value: 'Aster' } });
    });
    expect(search).toHaveValue('Aster');
    expect(search).toHaveFocus();
    await waitFor(() => expect(onQueryChange).toHaveBeenLastCalledWith(expect.objectContaining({ query: 'Aster', offset: 0 })));
    expect(names()).toEqual(['Zinnia', 'Aster']);

    search.focus();
    fireEvent.change(search, { target: { value: 'missing' } });
    await waitFor(() => expect(onQueryChange).toHaveBeenLastCalledWith(expect.objectContaining({ query: 'missing', offset: 0 })));
    expect(search).toHaveFocus();
    expect(names()).toEqual(['Zinnia', 'Aster']);
  });

  it('renders the current version thumbnail through the authenticated preview path', () => {
    const draftId = '019b1022-8a8e-7a86-96e8-3d458ac39004';
    const assetId = 'asset_019b1022-8a8e-7a86-96e8-3d458ac3900f';
    render(
      <DashboardHarness
        dashboard={{
          ...createUnprovisionedAuthoringDashboard(),
          packages: [dashboardPackage({
            thumbnailPreview: {
              kind: 'draft_asset',
              draftId,
              assetId,
              contentVersion: 'f'.repeat(64),
            },
          })],
        }}
      />,
    );

    const image = screen.getByAltText('');
    const expected = `/workshop/api/drafts/${draftId}/assets/${assetId}/preview/${'f'.repeat(64)}`;
    expect(new URL(image.getAttribute('src')!, window.location.href).href)
      .toBe(new URL(expected, window.location.href).href);
    expect(image).not.toHaveAttribute('srcset');
  });

  it('renders removed packages when the server returns the removed stage page', () => {
    const dashboard = {
      ...createUnprovisionedAuthoringDashboard(),
      packages: [
        dashboardPackage({}),
        dashboardPackage({
          packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39007',
          packageId: 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.gone',
          slug: 'gone',
          displayName: '被移除的作品',
          stage: 'removed',
          removedAt: '2026-07-19T03:00:00.000Z',
          isReadOnly: true,
          actions: [],
          latestRelease: {
            releaseId: '019b1022-8a8e-7a86-96e8-3d458ac39008',
            version: '1.0.0',
            publishedAt: '2026-07-18T00:00:00.000Z',
          },
        }),
      ],
    };

    render(<DashboardHarness dashboard={dashboard} query={{ ...DEFAULT_AUTHORING_DASHBOARD_QUERY, stage: 'removed' }} />);
    expect(screen.getByRole('heading', { name: '被移除的作品' })).toBeInTheDocument();
  });

  it('opens package actions in an accessible portal menu', async () => {
    const dashboard = {
      ...createUnprovisionedAuthoringDashboard(),
      packages: [dashboardPackage({})],
    };

    render(<DashboardHarness dashboard={dashboard} />);

    const trigger = screen.getByRole('button', { name: "More actions for 雪景增强" });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    await flushPendingUpdates();

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menuitem', { name: "View public page (not yet published)" }))
      .toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('menuitem', { name: "Delete work" }))
      .toBeInTheDocument();
  });

  it('closes a portaled delete confirmation when stale and keeps it closed on recovery', async () => {
    const dashboard = { ...createUnprovisionedAuthoringDashboard(), packages: [dashboardPackage({})] };
    const view = render(<DashboardHarness dashboard={dashboard} />);
    fireEvent.change(screen.getByRole('searchbox', { name: "Search works" }), { target: { value: '雪景' } });
    fireEvent.pointerDown(screen.getByRole('button', { name: "More actions for 雪景增强" }), { button: 0, ctrlKey: false });
    await flushPendingUpdates();
    fireEvent.click(screen.getByRole('menuitem', { name: "Delete work" }));
    await flushPendingUpdates();
    expect(screen.getByRole('button', { name: "Confirm deletion" })).toBeEnabled();
    view.rerender(<DashboardHarness actionsDisabled dashboard={dashboard} />);
    await flushPendingUpdates();
    expect(screen.queryByRole('button', { name: "Confirm deletion" })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: "More actions for 雪景增强" })).toBeDisabled();
    view.rerender(<DashboardHarness dashboard={dashboard} />);
    await flushPendingUpdates();
    expect(screen.queryByRole('button', { name: "Confirm deletion" })).not.toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: "Search works" })).toHaveValue('雪景');
    expect(packageApi.deleteUnpublishedPackage).not.toHaveBeenCalled();
  });

  it('keeps an unconfirmed deletion copyable with its failure ID, outcome and package', async () => {
    const failureId = '0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10';
    packageApi.deleteUnpublishedPackage.mockRejectedValueOnce(
      new DraftMutationRequestError('private detail', true, failureId, 'SERVICE_UNAVAILABLE', undefined, 503),
    );
    const dashboard = { ...createUnprovisionedAuthoringDashboard(), packages: [dashboardPackage({})] };
    render(<DashboardHarness dashboard={dashboard} />);
    fireEvent.pointerDown(screen.getByRole('button', { name: "More actions for 雪景增强" }), { button: 0, ctrlKey: false });
    await flushPendingUpdates();
    fireEvent.click(screen.getByRole('menuitem', { name: "Delete work" }));
    await flushPendingUpdates();
    fireEvent.click(screen.getByRole('button', { name: "Confirm deletion" }));

    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/could not confirm whether this completed/i);
    fireEvent.click(within(dialog).getByText('Diagnostics'));
    const report = within(dialog).getByText(new RegExp(`Diagnostic ID: ${failureId}`, 'u'));
    expect(report).toHaveTextContent('Operation：delete_unpublished_package');
    expect(report).toHaveTextContent('Outcome：unconfirmed');
    expect(report).toHaveTextContent('Package：mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow');
    expect(report).toHaveTextContent('HTTP status: 503');
    expect(report).not.toHaveTextContent('private detail');
  });

  it('keeps a committed deletion with a failed list refresh copyable as committed', async () => {
    packageApi.deleteUnpublishedPackage.mockResolvedValueOnce(undefined);
    projection.refreshFails = true;
    const dashboard = { ...createUnprovisionedAuthoringDashboard(), packages: [dashboardPackage({})] };
    render(<DashboardHarness dashboard={dashboard} />);
    fireEvent.pointerDown(screen.getByRole('button', { name: "More actions for 雪景增强" }), { button: 0, ctrlKey: false });
    await flushPendingUpdates();
    fireEvent.click(screen.getByRole('menuitem', { name: "Delete work" }));
    await flushPendingUpdates();
    fireEvent.click(screen.getByRole('button', { name: "Confirm deletion" }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/deleted/i);
    fireEvent.click(screen.getByText('Diagnostics'));
    const report = screen.getByText(/Operation：delete_unpublished_package/u);
    expect(report).toHaveTextContent('Outcome：committed');
    expect(report).toHaveTextContent('Package：mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow');
    projection.refreshFails = false;
  });

  it('opens a published package as an edit and restores the action after navigation starts', async () => {
    const nextDraftId = '019b1022-8a8e-7a86-96e8-3d458ac3900a';
    const created = deferred<{
      draftId: string;
    }>();
    packageApi.createNextVersionDraft.mockReturnValue(created.promise);
    render(
      <DashboardHarness
        dashboard={{
          ...createUnprovisionedAuthoringDashboard(),
          packages: [dashboardPackage({
            stage: 'published',
            isReadOnly: true,
            latestRelease: {
              releaseId: '019b1022-8a8e-7a86-96e8-3d458ac39008',
              version: '1.0.0',
              publishedAt: '2026-07-18T00:00:00.000Z',
            },
            actions: [{
              kind: 'next_version',
              packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39003',
            }],
          })],
        }}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: "Edit" }));
    expect(screen.getByRole('button', { name: "Edit" })).toBeDisabled();
    expect(screen.getByRole('button', { name: "Edit" })).toHaveAttribute('aria-busy', 'true');
    expect(packageApi.createNextVersionDraft).toHaveBeenCalledWith(
      '019b1022-8a8e-7a86-96e8-3d458ac39003',
      expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,
      ),
    );

    created.resolve({ draftId: nextDraftId });

    await waitFor(() => {
      expect(navigation.push).toHaveBeenCalledWith(
        `/workshop/drafts/${nextDraftId}/basic`,
      );
    });
    expect(screen.getByRole('button', { name: "Edit" })).toBeEnabled();
  });

  it('opens a rejected revision and restores the action after navigation starts', async () => {
    const submissionId = '019b1022-8a8e-7a86-96e8-3d458ac39006';
    const nextDraftId = '019b1022-8a8e-7a86-96e8-3d458ac3900b';
    const created = deferred<{ draftId: string }>();
    packageApi.getSubmissionRejection.mockResolvedValue({
      revisionCasToken: `rejection_cas_v1_${'a'.repeat(43)}`,
    });
    packageApi.createRejectedRevision.mockReturnValue(created.promise);
    render(
      <DashboardHarness
        dashboard={{
          ...createUnprovisionedAuthoringDashboard(),
          packages: [dashboardPackage({
            stage: 'rejected',
            isReadOnly: true,
            latestRejection: {
              reasonExcerpt: '简介需要补充安装说明。',
              decidedAt: '2026-07-18T01:00:00.000Z',
            },
            actions: [{ kind: 'revise', submissionId }],
          })],
        }}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: "Revise work" }));
    expect(screen.getByRole('button', { name: "Revise work" })).toBeDisabled();
    expect(screen.getByRole('button', { name: "Revise work" })).toHaveAttribute('aria-busy', 'true');

    created.resolve({ draftId: nextDraftId });

    await waitFor(() => {
      expect(navigation.push).toHaveBeenCalledWith(
        `/workshop/drafts/${nextDraftId}/basic`,
      );
    });
    expect(screen.getByRole('button', { name: "Revise work" })).toBeEnabled();
  });

  it('copies a package ID from its row', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    render(
      <DashboardHarness
        dashboard={{
          ...createUnprovisionedAuthoringDashboard(),
          packages: [dashboardPackage({})],
        }}
      />,
    );

    const copyButton = screen.getByRole('button', { name: "Copy package identifier" });
    fireEvent.click(copyButton);

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(
        'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow',
      );
    });
    expect(screen.getByRole('button', { name: "Copied" })).toBeInTheDocument();
  });

  it('sends compact filter selections to the server without hiding rows from the returned page', async () => {
    const dashboard = {
      ...createUnprovisionedAuthoringDashboard(),
      packages: [
        dashboardPackage({}),
        dashboardPackage({
          packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39009',
          packageId: 'dlc:daoyuan.official',
          packageType: 'dlc',
          slug: 'official',
          displayName: '官方扩展',
        }),
      ],
    };

    render(<DashboardHarness dashboard={dashboard} />);

    const trigger = screen.getByRole('button', {
      name: /^Filters and sorting/,
    });
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    await flushPendingUpdates();
    fireEvent.click(screen.getByRole('menuitemradio', { name: "Official DLC" }));
    await flushPendingUpdates();

    expect(screen.getByText('雪景增强')).toBeInTheDocument();
    expect(screen.getByText('官方扩展')).toBeInTheDocument();
    expect(trigger).toHaveAccessibleName(/Official DLC/);
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('renders the empty state with creation and directory links', () => {
    render(<DashboardHarness dashboard={createUnprovisionedAuthoringDashboard()} />);
    expect(screen.getByRole('link', { name: "Create your first MOD" }))
      .toHaveAttribute('href', '/workshop/create');
    expect(screen.getByRole('link', { name: "Browse public directory" }))
      .toHaveAttribute('href', '/workshop');
  });

  it('shows administrators the content management entry and broader dashboard scope', async () => {
    const dashboard = {
      ...createUnprovisionedAuthoringDashboard(),
      permissions: { canCreateMod: true, canCreateDlc: true },
      counts: { ...createUnprovisionedAuthoringDashboard().counts, ownedModCount: 1 },
      packages: [
        dashboardPackage({}),
        dashboardPackage({
          packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39005',
          packageId: 'mod:other.author.work',
          displayName: 'Other author work',
          actions: [{ kind: 'edit', draftId: '019b1022-8a8e-7a86-96e8-3d458ac39009' }],
        }),
        dashboardPackage({
          packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39007',
          packageId: 'dlc:daoyuan.official',
          packageType: 'dlc',
          displayName: 'Official DLC',
        }),
      ],
    };
    render(<DashboardHarness dashboard={dashboard} modCount={320} />);

    expect(screen.getByRole('button', { name: /^MOD\s*320$/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Content management' }))
      .toHaveAttribute('href', '/workshop/admin/packages');
    expect(screen.getAllByRole('link', { name: 'Continue editing' }).some((link) => (
      link.getAttribute('href') === '/workshop/drafts/019b1022-8a8e-7a86-96e8-3d458ac39009/basic'
    ))).toBe(true);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'More actions for 雪景增强' }), {
      button: 0,
      ctrlKey: false,
    });
    await flushPendingUpdates();
    expect(screen.getByRole('menuitem', { name: 'Delete work' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Other authors' }));
    fireEvent.pointerDown(screen.getByRole('button', { name: 'More actions for Other author work' }), {
      button: 0,
      ctrlKey: false,
    });
    await flushPendingUpdates();
    expect(screen.queryByRole('menuitem', { name: 'Delete work' })).not.toBeInTheDocument();
  });

  it('keeps the admin content management link hidden from ordinary authors', () => {
    render(<DashboardHarness dashboard={createUnprovisionedAuthoringDashboard()} />);
    expect(screen.queryByRole('link', { name: 'Content management' })).not.toBeInTheDocument();
  });

  it('keeps admin scope and filters available for an empty mine page and resets server queries', async () => {
    const initialQuery: WorkshopAuthoringDashboardQueryV1 = {
      ownership: 'mine', query: '', type: 'all', stage: 'all', sort: 'updated', stat: 'all', offset: 40, limit: 40,
    };
    const onQueryChange = vi.fn();
    const dashboard = {
      ...createUnprovisionedAuthoringDashboard(),
      permissions: { canCreateMod: true, canCreateDlc: true },
      packages: [],
    };
    const view = render(<DashboardHarness dashboard={dashboard} query={initialQuery} totalCount={0} onQueryChange={onQueryChange} />);

    expect(screen.getByRole('button', { name: 'Other authors' })).toHaveAttribute('aria-pressed', 'false');
    const search = screen.getByRole('searchbox', { name: 'Search works' });
    fireEvent.click(screen.getByRole('button', { name: 'Other authors' }));
    expect(onQueryChange).toHaveBeenLastCalledWith({ ...initialQuery, ownership: 'others', offset: 0 });
    const otherAuthorsQuery = { ...initialQuery, ownership: 'others' as const, offset: 0 };
    view.rerender(<DashboardHarness dashboard={dashboard} query={otherAuthorsQuery} totalCount={0} onQueryChange={onQueryChange} />);
    fireEvent.change(search, { target: { value: 'specific work' } });
    await waitFor(() => expect(onQueryChange).toHaveBeenLastCalledWith({ ...otherAuthorsQuery, query: 'specific work', offset: 0 }));
    const emptyOtherAuthorsQuery = { ...otherAuthorsQuery, query: 'specific work' };
    view.rerender(<DashboardHarness dashboard={dashboard} query={emptyOtherAuthorsQuery} totalCount={0} onQueryChange={onQueryChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(onQueryChange).toHaveBeenLastCalledWith({ ...DEFAULT_AUTHORING_DASHBOARD_QUERY });
  });

  it('navigates server pages explicitly and disables navigation while loading or at the boundary', () => {
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: vi.fn(),
    });
    const initialQuery: WorkshopAuthoringDashboardQueryV1 = {
      ownership: 'mine', query: '', type: 'all', stage: 'all', sort: 'updated', stat: 'all', offset: 40, limit: 40,
    };
    const onQueryChange = vi.fn();
    const dashboard = { ...createUnprovisionedAuthoringDashboard(), packages: [dashboardPackage({})] };
    const view = render(<DashboardHarness dashboard={dashboard} query={initialQuery} totalCount={81} onQueryChange={onQueryChange} />);

    expect(screen.getByText('Page 2 of 3')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(onQueryChange).toHaveBeenLastCalledWith({ ...initialQuery, offset: 80 });
    view.rerender(<DashboardHarness dashboard={dashboard} query={{ ...initialQuery, offset: 80 }} totalCount={81} onQueryChange={onQueryChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Previous page' }));
    expect(onQueryChange).toHaveBeenLastCalledWith(initialQuery);

    view.rerender(<DashboardHarness dashboard={dashboard} query={{ ...initialQuery, offset: 80 }} totalCount={81} onQueryChange={onQueryChange} />);
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
    view.rerender(<DashboardHarness dashboard={dashboard} query={initialQuery} totalCount={81} isLoading onQueryChange={onQueryChange} />);
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
  });
});
