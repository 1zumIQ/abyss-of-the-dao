import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ToastProvider } from '@daoyuan/ui/toast';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import type { ComponentProps, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';

import {
  consumerDirectoryPageCodec,
  consumerExactReleasePageCodec,
  consumerPackagePageCodec,
  consumerPublisherPageCodec,
  type ConsumerDirectoryPageV1,
} from '@daoyuan/registry/domain/public-index-query';
import type {
  ConsumerReleaseContentV1,
} from '@daoyuan/registry/domain/release-document-presentation';

import type { ConsumerRegistryActions } from '@daoyuan/registry/action-slots';
import { ConsumerRegistryActionsContext } from '../ConsumerRegistryActionsContext';
import {
  ConsumerDirectoryPage as DirectoryPage,
  ConsumerDirectoryPageFallback,
} from './ConsumerDirectoryPage';
import { ConsumerExactReleasePage as ExactReleasePage } from '../ConsumerExactReleasePage';
import { ConsumerNotFoundRecovery as NotFoundRecovery } from '../ConsumerNotFoundRecovery';
import { ConsumerPackagePage as PackagePage } from '../ConsumerPackagePage';
import {
  ConsumerPublisherPage as PublisherPage,
  ConsumerPublisherPageFallback,
} from '../ConsumerPublisherPage';

// Registry pages render the consumer's action slots; these cases bind none.
const noConsumerActions: ConsumerRegistryActions = Object.freeze({
  slots: Object.freeze({
    DirectoryPackageAction: () => null,
    DirectoryPackageStatus: () => null,
    ExactReleaseAction: () => null,
    RegistryStatus: () => null,
    UnavailablePackageAction: () => null,
  }),
  installedPackageIds: new Set<string>(),
  isPackageUpdatable: () => false,
});

/** Renders a Registry page with the consumer layout's action context bound. */
function withConsumerActions<Props extends object>(Page: (props: Props) => ReactNode) {
  return function ConsumerActionsBoundPage(props: Props) {
    return (
      <ConsumerRegistryActionsContext.Provider value={noConsumerActions}>
        <Page {...props} />
      </ConsumerRegistryActionsContext.Provider>
    );
  };
}

const ConsumerDirectoryPage = withConsumerActions(DirectoryPage);
const ConsumerExactReleasePage = withConsumerActions(ExactReleasePage);
const ConsumerNotFoundRecovery = withConsumerActions(NotFoundRecovery);
const ConsumerPackagePage = withConsumerActions(PackagePage);
const ConsumerPublisherPage = withConsumerActions(PublisherPage);

const mockedRegistry = vi.hoisted(() => ({
  query: vi.fn(),
  releaseContent: {
    open: vi.fn(),
    query: vi.fn(),
  },
  retry: vi.fn(),
  value: {} as Record<string, unknown>,
}));
const mockedNavigation = vi.hoisted(() => ({
  pathname: '/workshop',
  searchParams: new URLSearchParams(),
  router: {
    replace: () => undefined,
    push: () => undefined,
  },
}));
const mockedDownloadCounts = vi.hoisted(() => ({
  counts: new Map<string, number>(),
}));

vi.mock(
  '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext',
  () => ({
    useWorkshopConsumerRegistry: () => mockedRegistry.value,
  }),
);

vi.mock('../use-package-download-counts', () => ({
  usePackageDownloadCount: (packageId: string) => mockedDownloadCounts.counts.get(packageId) ?? null,
  usePackageDownloadCounts: () => ({ counts: mockedDownloadCounts.counts, failed: false, retry: vi.fn() }),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => mockedNavigation.pathname,
  useSearchParams: () => mockedNavigation.searchParams,
  useRouter: () => mockedNavigation.router,
}));

vi.mock('next/form', () => ({
  default: ({ children, ...props }: ComponentProps<'form'>) => (
    <form {...props}>{children}</form>
  ),
}));

vi.mock('next/link', () => ({
  default: ({ children, href, prefetch: _prefetch, replace: _replace, ...props }: Readonly<{
    children: ReactNode;
    href: string;
    prefetch?: boolean;
    replace?: boolean;
  }>) => <a {...props} href={href}>{children}</a>,
}));

vi.mock('@daoyuan/ui/badge', () => ({
  Badge: ({ children }: Readonly<{ children: ReactNode }>) => <span>{children}</span>,
}));

function directoryPage(
  packageId: string,
  displayName: string,
  version: string,
): ConsumerDirectoryPageV1 {
  return {
    items: [{
      packageId,
      type: 'dlc',
      publisher: null,
      thumbnail: null,
      latestRelease: {
        version,
        displayName,
        summary: `${displayName} summary`,
        tags: ['story'],
        publishedAt: '2026-07-20T00:00:00.000Z',
      },
      recentAvailableVersions: [version],
    }],
    nextCursor: null,
  };
}

function renderPage(element: ReactNode) {
  return render(<NuqsTestingAdapter>{element}</NuqsTestingAdapter>, { wrapper: ToastProvider });
}

const detailPackageId = 'dlc:daoyuan.recovery';
const releaseSummary = {
  version: '2.0.0',
  displayName: 'Recovered Release',
  summary: 'Recovered release summary',
  tags: ['story', 'visual'] as ['story', 'visual'],
  publishedAt: '2026-07-20T00:00:00.000Z',
} as const;
const exactRelease = {
  ...releaseSummary,
  packageId: detailPackageId,
  type: 'dlc' as const,
  publisher: null,
  availability: 'available' as const,
  contentCounts: {
    openingPresets: 0,
    worldbook: 1,
    character: 0,
    regex: 0,
    script: 0,
    styles: 0,
    assets: 0,
  },
  relationCounts: { dependencies: 1, conflicts: 0 },
  relations: {
    dependencies: [{ targetId: 'daoyuan.core', range: '>=5.2.0 <6.0.0' }],
    conflicts: [],
    totalCount: 1,
    truncated: false,
  },
  artifact: {
    sha256: 'a'.repeat(64),
    byteLength: 2_048,
    mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
  },
};
const releaseHistory = {
  packageId: detailPackageId,
  type: 'dlc' as const,
  releases: [{ ...releaseSummary, availability: 'available' as const }],
};
const packageProjection = consumerPackagePageCodec.encode({
  detail: {
    packageId: detailPackageId,
    type: 'dlc',
    publisher: null,
    latestRelease: exactRelease,
  },
  history: releaseHistory,
});
const exactProjection = consumerExactReleasePageCodec.encode({
  package: {
    packageId: detailPackageId,
    type: 'dlc',
    publisher: null,
    latestRelease: { ...releaseSummary, availability: 'available' },
  },
  release: exactRelease,
  history: releaseHistory,
});
// Release detail content reads the overview after mounting. Empty README and
// zero content counts render no sections that would interfere with page assertions.
const emptyReleaseContent: ConsumerReleaseContentV1 = {
  packageId: detailPackageId,
  version: '2.0.0',
  availability: 'available',
  readme: {
    preview: null,
    totalByteLength: 0,
    truncated: false,
    allowedImageUrls: [],
  },
  entries: { items: [], totalCount: 0, truncated: false },
  assets: { items: [], totalCount: 0, truncated: false },
  styles: { items: [], totalCount: 0, truncated: false },
  relations: { dependencies: [], conflicts: [], totalCount: 0, truncated: false },
};

describe('consumer directory Registry takeover', () => {
  afterEach(() => flushPendingUpdates());
  beforeEach(() => {
    mockedNavigation.pathname = '/workshop';
    mockedRegistry.query.mockReset();
    mockedRegistry.retry.mockReset();
    mockedRegistry.retry.mockResolvedValue(true);
    mockedRegistry.releaseContent.open.mockReset();
    mockedRegistry.releaseContent.open.mockResolvedValue(emptyReleaseContent);
    mockedRegistry.releaseContent.query.mockReset();
    mockedRegistry.value = {
      consumerRegistry: { query: mockedRegistry.query },
      failureReason: null,
      readOnly: false,
      releaseContent: mockedRegistry.releaseContent,
      retry: mockedRegistry.retry,
      status: 'ready',
    };
    mockedDownloadCounts.counts = new Map();
  });

  it.each([
    ['?query=Alpha', true],
    // Pagination cursors are no longer directory URL state; old cursor parameters do not affect reuse.
    ['?cursor=legacy_cursor', true],
    ['?query=Alpha&type=dlc', false],
    ['?query=Alpha&tag=story', false],
  ] as const)('reuses the directory SSR first page only for the default type/tag scope: %s', async (searchParams, reusable) => {
    mockedDownloadCounts.counts = new Map([['dlc:daoyuan.alpha', 12_345]]);
    mockedRegistry.query.mockReturnValue(new Promise(() => undefined));
    render(<NuqsTestingAdapter searchParams={searchParams}>
      <ConsumerDirectoryPage initialProjection={consumerDirectoryPageCodec.encode(
        directoryPage('dlc:daoyuan.alpha', 'Alpha SSR', '1.0.0'),
      )} />
    </NuqsTestingAdapter>);
    expect(screen.queryByRole('heading', { name: 'Alpha SSR' }) !== null).toBe(reusable);
    if (reusable) expect(screen.getByLabelText("Downloads: 12,345")).toBeInTheDocument();
    await flushPendingUpdates();
  });

  it('reuses the publisher SSR first page', async () => {
    const publisherId = `pub_v1_${'e'.repeat(32)}`;
    const publisher = { publisherId, currentDisplayName: 'SSR Author', currentAvatarUrl: null };
    const packages = directoryPage(`mod:${publisherId}.alpha`, 'Alpha Published', '1.0.0');
    packages.items[0] = { ...packages.items[0], type: 'mod', publisher };
    mockedDownloadCounts.counts = new Map([[packages.items[0].packageId, 7]]);
    mockedRegistry.query.mockReturnValue(new Promise(() => undefined));
    render(<NuqsTestingAdapter searchParams="?query=Alpha&type=mod&tag=story">
      <ConsumerPublisherPage publisherId={publisherId}
        initialProjection={consumerPublisherPageCodec.encode({ publisher, packages })} />
    </NuqsTestingAdapter>);
    expect(screen.getByRole('heading', { name: 'Alpha Published' })).toBeInTheDocument();
    expect(screen.getByLabelText("Downloads: 7")).toBeInTheDocument();
    await flushPendingUpdates();
  });

  it('filters and sorts the full publisher collection without leaving the author scope', async () => {
    const publisherId = `pub_v1_${'d'.repeat(32)}`;
    const publisher = { publisherId, currentDisplayName: 'Scoped Author', currentAvatarUrl: null };
    const alpha = directoryPage(`mod:${publisherId}.alpha`, 'Alpha Story', '1.0.0');
    const beta = directoryPage(`mod:${publisherId}.beta`, 'Beta Character', '1.0.0');
    alpha.items[0] = { ...alpha.items[0], type: 'mod', publisher };
    beta.items[0] = { ...beta.items[0], type: 'mod', publisher,
      latestRelease: { ...beta.items[0].latestRelease, tags: ['character'] } };
    const first = { ...alpha, nextCursor: 'publisher_next' };
    mockedRegistry.query.mockImplementation((input: { kind: string; publisherId?: string; query: { data: { cursor: string | null } } }) => {
      if (input.kind !== 'publisher' || input.publisherId !== publisherId) return Promise.reject(new Error('Wrong scope'));
      return Promise.resolve({ kind: 'publisher', projection: consumerPublisherPageCodec.encode({
        publisher, packages: input.query.data.cursor === 'publisher_next' ? beta : first,
      }) });
    });
    mockedDownloadCounts.counts = new Map([[alpha.items[0].packageId, 1], [beta.items[0].packageId, 10]]);
    render(<NuqsTestingAdapter hasMemory resetUrlUpdateQueueOnMount={false}><ConsumerPublisherPage publisherId={publisherId}
      initialProjection={consumerPublisherPageCodec.encode({ publisher, packages: first })} /></NuqsTestingAdapter>);
    await screen.findByRole('heading', { name: 'Beta Character' });
    expect(screen.getByRole('heading', { name: 'Scoped Author' })).toBeInTheDocument();
    // Publisher and public directories share random default ordering without promising Registry order.
    expect(screen.getByRole('radio', { name: "Random sort" })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: "Sort by downloads" }));
    await waitFor(() => expect(within(screen.getByRole('region', { name: "Public content" })).getAllByRole('heading')
      .map((heading) => heading.textContent)).toEqual(['Beta Character', 'Alpha Story']));
    const filters = within(screen.getByRole('complementary', { name: "Directory filters" }));
    fireEvent.click(filters.getByRole('radio', { name: "Character" }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Alpha Story' })).not.toBeInTheDocument());
    expect(screen.getByRole('heading', { name: 'Beta Character' })).toBeInTheDocument();
    fireEvent.click(filters.getByRole('radio', { name: "DLC" }));
    await screen.findByText("No matching works");
    fireEvent.click(filters.getByRole('radio', { name: "All types" }));
    await screen.findByRole('heading', { name: 'Beta Character' });
  });

  it('fails closed instead of exposing a new SSR generation after takeover', async () => {
    let rejectNextRoute!: (reason: unknown) => void;
    mockedRegistry.query.mockImplementation((
      registryQuery: { query: { data?: { type?: string } } },
    ) => (
      registryQuery.query.data?.type === 'dlc'
        ? new Promise<never>((_, reject) => {
          rejectNextRoute = reject;
        })
        : Promise.resolve({
          kind: 'directory',
          projection: consumerDirectoryPageCodec.encode(
            directoryPage('dlc:daoyuan.registry', 'Registry Pinned', '2.0.0'),
          ),
        })
    ));
    const view = renderPage(
      <ConsumerDirectoryPage
        initialProjection={consumerDirectoryPageCodec.encode(
          directoryPage('dlc:daoyuan.server', 'Server Initial', '1.0.0'),
        )}
      />,
    );
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /^Registry Pinned/ }))
        .toBeInTheDocument();
    });

    view.rerender(
      <NuqsTestingAdapter searchParams="type=dlc" hasMemory>
        <ConsumerDirectoryPage
          initialProjection={consumerDirectoryPageCodec.encode(
            directoryPage('dlc:daoyuan.server_next', 'Server Next', '3.0.0'),
          )}
        />
      </NuqsTestingAdapter>,
    );

    expect(screen.getByRole('status'))
      .toHaveTextContent("Sorting…");
    expect(screen.queryByRole('heading', { name: "Finding public content" }))
      .not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /^Registry Pinned/ }))
      .not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /^Server Next/ }))
      .not.toBeInTheDocument();

    await waitFor(() => {
      expect(mockedRegistry.query).toHaveBeenCalledWith(
        expect.objectContaining({
          query: expect.objectContaining({ data: expect.objectContaining({ type: 'dlc' }) }),
        }),
      );
    });
    await act(async () => rejectNextRoute(new Error('snapshot unavailable')));
    expect(screen.getByText("Directory unavailable")).toBeInTheDocument();
    expect(screen.getByText(
      "Couldn't load the directory. Try again later.",
    ))
      .toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /^Server Next/ }))
      .not.toBeInTheDocument();

    mockedRegistry.query.mockResolvedValueOnce({
      kind: 'directory',
      projection: consumerDirectoryPageCodec.encode(
        directoryPage('dlc:daoyuan.recovered', 'Retry Recovered', '4.0.0'),
      ),
    });
    fireEvent.click(screen.getByRole('button', {
      name: "Reload directory",
    }));

    expect(mockedRegistry.retry).toHaveBeenCalledOnce();
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /^Retry Recovered/ }))
        .toBeInTheDocument();
    });
  });

  it('keeps directory filters available while registry data is loading', async () => {
    mockedRegistry.query.mockReturnValue(new Promise(() => undefined));
    renderPage(
      <ConsumerDirectoryPage
        initialProjection={consumerDirectoryPageCodec.encode(
          directoryPage('dlc:daoyuan.alpha', 'Alpha', '1.0.0'),
        )}
      />,
    );
    // The window virtualizer enables itself through queueMicrotask; settle
    // that deferred update inside act before asserting.
    await flushPendingUpdates();

    expect(screen.getByRole('complementary', { name: "Directory filters" })).toBeInTheDocument();
    expect(within(screen.getByRole('complementary', { name: "Directory filters" })).getByRole('radio', { name: "All types" })).toBeChecked();
    expect(screen.getByRole('radio', { name: "All themes" })).toBeChecked();
  });

  it('summarizes active filters as removable chips and recovers an empty result from the empty state', async () => {
    mockedRegistry.query.mockReturnValue(new Promise(() => undefined));
    render(<NuqsTestingAdapter searchParams="?query=Nothing%20here" hasMemory>
      <ConsumerDirectoryPage initialProjection={consumerDirectoryPageCodec.encode(
        directoryPage('dlc:daoyuan.alpha', 'Alpha', '1.0.0'),
      )} />
    </NuqsTestingAdapter>, { wrapper: ToastProvider });
    await flushPendingUpdates();

    expect(screen.getByRole('heading', { level: 1, name: "Public directory" })).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: "Active filters" }))
      .getByRole('button', { name: "Remove filter: “Nothing here”" })).toBeInTheDocument();
    expect(screen.getByText("No matching works")).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: "Clear filters" }));

    await screen.findByRole('heading', { name: 'Alpha' });
    expect(screen.queryByRole('group', { name: "Active filters" })).not.toBeInTheDocument();
    expect(screen.getByText("MODs and DLC", { exact: false })).toHaveTextContent(/1\s+work$/u);
  });

  it('holds the partial collection behind the reveal until the walk completes, then sorts the full collection', async () => {
    const first = { ...directoryPage('dlc:daoyuan.first', 'First Page', '1.0.0'), nextCursor: 'page_two' };
    const second = directoryPage('dlc:daoyuan.second', 'Second Page', '1.0.0');
    mockedDownloadCounts.counts = new Map([['dlc:daoyuan.first', 1], ['dlc:daoyuan.second', 9]]);
    let resolveNext!: (value: unknown) => void;
    mockedRegistry.query.mockImplementation((input: { query: { data: { cursor: string | null } } }) => (
      input.query.data.cursor === 'page_two'
        ? new Promise((resolve) => { resolveNext = resolve; })
        : Promise.resolve({ kind: 'directory', projection: consumerDirectoryPageCodec.encode(first) })
    ));
    render(
      <NuqsTestingAdapter searchParams="?tag=story" hasMemory resetUrlUpdateQueueOnMount={false}>
        <ConsumerDirectoryPage initialProjection={consumerDirectoryPageCodec.encode(first)} />
      </NuqsTestingAdapter>,
    );
    // Hide the first page until collection completes: random ordering requires the full set,
    // and later additions would otherwise reorder visible entries.
    await screen.findByRole('heading', { name: /^First Page/, hidden: true });
    await waitFor(() => expect(resolveNext).toBeTypeOf('function'));
    expect(screen.getByText("Sorting…")).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /^First Page/, hidden: true })).not.toBeVisible();
    // Filter and sort controls remain interactive while waiting.
    expect(screen.getByRole('complementary', { name: "Directory filters" })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: "Story" })).toBeChecked();
    expect(screen.getByRole('radio', { name: "Random sort" })).toBeChecked();
    expect(screen.getByRole('radio', { name: "Sort by downloads" })).toBeDisabled();
    await act(async () => resolveNext({ kind: 'directory', projection: consumerDirectoryPageCodec.encode(second) }));
    await screen.findByRole('heading', { name: /^Second Page/ });
    expect(screen.getByRole('heading', { name: /^First Page/ })).toBeVisible();
    const titles = () => within(screen.getByRole('region', { name: "Public content" })).getAllByRole('heading').map((heading) => heading.textContent);
    // Each item shares the page random total order, without preserving Registry order.
    expect(titles().slice().sort()).toEqual(['First Page', 'Second Page']);
    fireEvent.click(screen.getByRole('radio', { name: "Sort by downloads" }));
    await waitFor(() => expect(titles()).toEqual(['Second Page', 'First Page']));
    fireEvent.click(screen.getByRole('radio', { name: "Sort by publication date" }));
    await waitFor(() => expect(titles()).toEqual(['First Page', 'Second Page']));
    expect(screen.getByRole('radio', { name: "Story" })).toBeChecked();
  });

  it('writes the sort selection to the URL and never a page cursor', async () => {
    const onUrlUpdate = vi.fn();
    const first = directoryPage('dlc:daoyuan.first', 'First Page', '1.0.0');
    mockedDownloadCounts.counts = new Map([[first.items[0].packageId, 0]]);
    mockedRegistry.query.mockResolvedValue({
      kind: 'directory',
      projection: consumerDirectoryPageCodec.encode(first),
    });
    render(
      <NuqsTestingAdapter hasMemory resetUrlUpdateQueueOnMount={false} onUrlUpdate={onUrlUpdate}>
        <ConsumerDirectoryPage initialProjection={consumerDirectoryPageCodec.encode(first)} />
      </NuqsTestingAdapter>,
      { wrapper: ToastProvider },
    );
    await screen.findByRole('heading', { name: 'First Page' });
    const lastSearchParams = () => onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;

    fireEvent.click(screen.getByRole('radio', { name: "Sort by publication date" }));
    await waitFor(() => expect(lastSearchParams().get('sort')).toBe('latest'));

    fireEvent.click(screen.getByRole('radio', { name: "Sort by downloads" }));
    await waitFor(() => expect(lastSearchParams().get('sort')).toBe('downloads'));
    // The directory is a complete virtual list with no page position to write back.
    expect(lastSearchParams().has('cursor')).toBe(false);
  });

  it('retains readable cards after a continuation fails and retries without duplicates', async () => {
    const first = { ...directoryPage('dlc:daoyuan.first', 'First Page', '1.0.0'), nextCursor: 'page_two' };
    const second = directoryPage('dlc:daoyuan.second', 'Second Page', '1.0.0');
    let unavailable = true;
    mockedRegistry.query.mockImplementation((input: { query: { data: { cursor: string | null } } }) => {
      if (input.query.data.cursor !== 'page_two') return Promise.resolve({ kind: 'directory', projection: consumerDirectoryPageCodec.encode(first) });
      return unavailable ? Promise.reject(new Error('Temporarily unavailable'))
        : Promise.resolve({ kind: 'directory', projection: consumerDirectoryPageCodec.encode(second) });
    });
    render(<NuqsTestingAdapter><ConsumerDirectoryPage initialProjection={consumerDirectoryPageCodec.encode(first)} /></NuqsTestingAdapter>);
    await screen.findByRole('button', { name: "Retry" });
    expect(screen.getByRole('heading', { name: 'First Page' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: "Sort by downloads" })).toBeDisabled();
    unavailable = false;
    fireEvent.click(screen.getByRole('button', { name: "Retry" }));
    await screen.findByRole('heading', { name: 'Second Page' });
    expect(screen.getAllByRole('heading', { name: 'First Page' })).toHaveLength(1);
  });

  it('recovers an RSC 404 from the older Registry-pinned publisher Index', async () => {
    const publisherId = `pub_v1_${'a'.repeat(32)}`;
    mockedRegistry.query.mockResolvedValue({
      kind: 'publisher',
      projection: consumerPublisherPageCodec.encode({
        publisher: {
          publisherId,
          currentDisplayName: 'Pinned Publisher',
          currentAvatarUrl: null,
        },
        packages: { items: [], nextCursor: null },
      }),
    });
    renderPage(
      <ConsumerPublisherPage
        initialProjection={null}
        publisherId={publisherId}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Pinned Publisher' }))
        .toBeInTheDocument();
    });
    expect(screen.queryByText("Content not found")).not.toBeInTheDocument();
  });

  it('retains the real 404 fallback when pinned recovery fails', async () => {
    const publisherId = `pub_v1_${'b'.repeat(32)}`;
    mockedRegistry.query.mockRejectedValue(new Error('recovery unavailable'));
    renderPage(
      <ConsumerPublisherPage
        initialProjection={null}
        publisherId={publisherId}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("Check the link or browse the directory."))
        .toBeInTheDocument();
    });
    expect(screen.getByText("Content not found")).toBeInTheDocument();
  });

  it('recovers package and exact-release 404s from the Registry-pinned Index', async () => {
    mockedDownloadCounts.counts = new Map([[detailPackageId, 11]]);
    mockedRegistry.query.mockResolvedValue({
      kind: 'latest-package',
      projection: packageProjection,
    });
    const packageView = renderPage(
      <ConsumerPackagePage
        initialProjection={null}
        packageId={detailPackageId}
      />,
    );
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Recovered Release' }))
        .toBeInTheDocument();
    });
    expect(screen.getByLabelText("Downloads: 11")).toBeInTheDocument();
    packageView.unmount();

    mockedRegistry.query.mockResolvedValue({
      kind: 'exact-release',
      projection: exactProjection,
    });
    renderPage(
      <ConsumerExactReleasePage
        initialProjection={null}
        packageId={detailPackageId}
        version="2.0.0"
      />,
    );
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Recovered Release' }))
        .toBeInTheDocument();
    });
    expect(screen.getByLabelText("Downloads: 11")).toBeInTheDocument();
  });

  it('places the package links slot on the latest-package page only', async () => {
    const actions: ConsumerRegistryActions = {
      ...noConsumerActions,
      slots: {
        ...noConsumerActions.slots,
        PackageLinks: ({ packageId }) => <a href={`/elsewhere/${packageId}`}>Package elsewhere</a>,
      },
    };
    const withLinks = (element: ReactNode) => (
      <ConsumerRegistryActionsContext.Provider value={actions}>{element}</ConsumerRegistryActionsContext.Provider>
    );
    const withoutInstallableRelease = consumerPackagePageCodec.encode({
      detail: { packageId: detailPackageId, type: 'dlc', publisher: null, latestRelease: null },
      history: { ...releaseHistory, releases: [{ ...releaseSummary, availability: 'yanked' }] },
    });
    mockedRegistry.query.mockReturnValue(new Promise(() => undefined));

    for (const initialProjection of [packageProjection, withoutInstallableRelease]) {
      const view = renderPage(withLinks(
        <PackagePage initialProjection={initialProjection} packageId={detailPackageId} />,
      ));
      await flushPendingUpdates();
      expect(screen.getByRole('link', { name: 'Package elsewhere' }))
        .toHaveAttribute('href', `/elsewhere/${detailPackageId}`);
      view.unmount();
    }

    renderPage(withLinks(
      <ExactReleasePage initialProjection={exactProjection} packageId={detailPackageId} version="2.0.0" />,
    ));
    await flushPendingUpdates();
    expect(screen.getByRole('heading', { name: 'Recovered Release' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Package elsewhere' })).not.toBeInTheDocument();
  });

  it('atomically replaces stale SSR detail with pinned not-found', async () => {
    mockedRegistry.query.mockResolvedValue({
      kind: 'not-found',
      resource: 'package',
    });
    renderPage(
      <ConsumerPackagePage
        initialProjection={packageProjection}
        packageId={detailPackageId}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Recovered Release' }))
      .toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText("Content not found")).toBeInTheDocument();
    });
    expect(screen.queryByRole('heading', { name: 'Recovered Release' }))
      .not.toBeInTheDocument();
  });

  it('drops a late Registry result after the directory route query changes', async () => {
    let resolveFirst!: (value: unknown) => void;
    let resolveSecond!: (value: unknown) => void;
    mockedRegistry.query.mockImplementation((
      registryQuery: { query: { data?: { type?: string } } },
    ) => (
      registryQuery.query.data?.type === 'dlc'
        ? new Promise((resolve) => {
          resolveSecond = resolve;
        })
        : new Promise((resolve) => {
          resolveFirst = resolve;
        })
    ));
    const view = renderPage(
      <ConsumerDirectoryPage
        initialProjection={consumerDirectoryPageCodec.encode(
          directoryPage('dlc:daoyuan.alpha', 'Alpha', '1.0.0'),
        )}
      />,
    );
    view.rerender(
      <NuqsTestingAdapter searchParams="type=dlc" hasMemory>
        <ConsumerDirectoryPage
          initialProjection={consumerDirectoryPageCodec.encode(
            directoryPage('dlc:daoyuan.server_beta', 'Server Beta', '1.0.0'),
          )}
        />
      </NuqsTestingAdapter>,
    );
    await waitFor(() => {
      expect(mockedRegistry.query).toHaveBeenCalledWith(
        expect.objectContaining({
          query: expect.objectContaining({ data: expect.objectContaining({ type: 'dlc' }) }),
        }),
      );
    });
    await act(async () => {
      resolveSecond({
        kind: 'directory',
        projection: consumerDirectoryPageCodec.encode(
          directoryPage('dlc:daoyuan.registry_beta', 'Registry Beta', '2.0.0'),
        ),
      });
    });
    expect(screen.getByRole('heading', { name: /^Registry Beta/ }))
      .toBeInTheDocument();

    await act(async () => {
      resolveFirst({
        kind: 'directory',
        projection: consumerDirectoryPageCodec.encode(
          directoryPage('dlc:daoyuan.late_alpha', 'Late Alpha', '3.0.0'),
        ),
      });
    });
    expect(screen.getByRole('heading', { name: /^Registry Beta/ }))
      .toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Late Alpha/ }))
      .not.toBeInTheDocument();
  });

  it.each([
    {
      pathname: '/workshop/publishers/pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      result: {
        kind: 'publisher' as const,
        projection: consumerPublisherPageCodec.encode({
          publisher: {
            publisherId: `pub_v1_${'a'.repeat(32)}`,
            currentDisplayName: 'Path Publisher',
            currentAvatarUrl: null,
          },
          packages: { items: [], nextCursor: null },
        }),
      },
      heading: 'Path Publisher',
    },
    {
      pathname: '/workshop/packages/dlc%3Adaoyuan.recovery',
      result: { kind: 'latest-package' as const, projection: packageProjection },
      heading: 'Recovered Release',
    },
    {
      pathname: '/workshop/packages/dlc%3Adaoyuan.recovery/releases/2.0.0',
      result: { kind: 'exact-release' as const, projection: exactProjection },
      heading: 'Recovered Release',
    },
  ])('routes pinned recovery for $pathname', async ({ pathname, result, heading }) => {
    mockedNavigation.pathname = pathname;
    mockedRegistry.query.mockResolvedValue(result);
    renderPage(<ConsumerNotFoundRecovery />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument();
    });
  });
});

describe('directory route fallbacks', () => {
  it.each([
    ['public directory', ConsumerDirectoryPageFallback, 'Public directory'],
    ['publisher', ConsumerPublisherPageFallback, "Publisher's packages"],
  ])('renders the %s chrome around the pending loader before the client page takes over', (_, Fallback, heading) => {
    render(<Fallback />);

    expect(screen.getByRole('complementary', { name: 'Directory filters' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Sorting…');
  });
});
