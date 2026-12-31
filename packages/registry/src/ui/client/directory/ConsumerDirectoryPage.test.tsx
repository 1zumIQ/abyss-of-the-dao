import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ToastProvider } from '@daoyuan/ui/toast';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import type { ComponentProps, ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installSynchronousAnimationFrame } from '@daoyuan/config/testing/install-synchronous-animation-frame';

import { releaseBrowseCodec, type ReleaseBrowseIdentity } from '@daoyuan/registry/domain/release-browse';
import { packageDownloadCountsCodec, registryPackageDownloadCountsApiUrl } from '@daoyuan/registry/domain';
import { workshopPackageTagLabel } from '@daoyuan/release-presentation/domain/package-tags';
import {
  consumerDirectoryPageCodec,
  consumerExactReleasePageCodec,
  consumerPackagePageCodec,
  consumerPublisherPageCodec,
  type ConsumerDirectoryPageV1,
} from '@daoyuan/registry/domain/public-index-query';
import { registryMessages } from '@daoyuan/registry/messages';
import {
  WorkshopConsumerRegistryContext,
  type WorkshopConsumerRegistryContextValue,
} from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';

import type { ConsumerRegistryActions } from '@daoyuan/registry/action-slots';
import { registryQueryFailure } from '../../../../testing/registry-query-failure';
import { ConsumerRegistryActionsContext } from '../ConsumerRegistryActionsContext';
import {
  ConsumerDirectoryPage,
  ConsumerDirectoryPageFallback,
} from './ConsumerDirectoryPage';
import { ConsumerExactReleasePage } from '../ConsumerExactReleasePage';
import { ConsumerNotFoundRecovery } from '../ConsumerNotFoundRecovery';
import { ConsumerPackagePage } from '../ConsumerPackagePage';
import {
  ConsumerPublisherPage,
  ConsumerPublisherPageFallback,
} from '../ConsumerPublisherPage';

const t = (key: keyof typeof registryMessages.en, parameters?: MessageParameters) =>
  translate(registryMessages, 'en', key, parameters);
const tagLabel = (tag: 'story' | 'character') =>
  workshopPackageTagLabel(tag);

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

const mockedNavigation = vi.hoisted(() => ({
  pathname: '/workshop',
  searchParams: new URLSearchParams(),
  router: {
    replace: () => undefined,
    push: () => undefined,
  },
}));

vi.mock('next/navigation', () => ({
  usePathname: () => mockedNavigation.pathname,
  useSearchParams: () => mockedNavigation.searchParams,
  useRouter: () => mockedNavigation.router,
}));

/** The pinned Registry client is the network boundary; each case scripts its answers. */
const registryQuery = vi.fn();
/** What the ready session reads from its Index at once for a scope. */
const registryCollection = vi.fn<WorkshopConsumerRegistryContextValue['consumerRegistry']['collection']>();
const registryRetry = vi.fn<() => Promise<boolean>>();
let registry: WorkshopConsumerRegistryContextValue;
/** Download counts the Workshop count API serves; unlisted packages count zero. */
let downloadCounts: Map<string, number>;
const downloadCountsPath = new URL(registryPackageDownloadCountsApiUrl(['dlc:daoyuan.any']), 'http://localhost').pathname;

const matches = vi.fn<(id: string) => Promise<boolean>>();
function releaseIdentity(packageId: string, version: string): ReleaseBrowseIdentity {
  return { packageId, version, availability: 'available', documentSha256: packageId.endsWith('alpha') ? 'a'.repeat(64) : 'b'.repeat(64) };
}

async function serveDownloadCounts(input: Parameters<typeof globalThis.fetch>[0]): Promise<Response> {
  const url = new URL(String(input), 'http://localhost');
  if (url.searchParams.get('kind') === 'search') {
    const id = decodeURIComponent(url.pathname.split('/').at(-4)!);
    const matched = await matches(id);
    return Response.json(releaseBrowseCodec.encode({
      ...releaseIdentity(id, '1.0.0'),
      view: { kind: 'search', projection: { offset: 0, texts: matched ? ['needle'] : [], nextOffset: null } },
    }));
  }
  if (url.pathname !== downloadCountsPath) throw new TypeError(`Unexpected request: ${url.pathname}`);
  return Response.json(packageDownloadCountsCodec.encode({
    asOf: new Date().toISOString(),
    items: url.searchParams.getAll('packageId')
      .map((packageId) => ({ packageId, downloadCount: downloadCounts.get(packageId) ?? 0 })),
  }));
}

function Providers({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <WorkshopConsumerRegistryContext.Provider value={registry}>
      <ConsumerRegistryActionsContext.Provider value={noConsumerActions}>
        <ToastProvider>{children}</ToastProvider>
      </ConsumerRegistryActionsContext.Provider>
    </WorkshopConsumerRegistryContext.Provider>
  );
}

type AdapterProps = Omit<ComponentProps<typeof NuqsTestingAdapter>, 'children'>;

function renderPage(element: ReactNode, adapter: AdapterProps = {}) {
  return render(<NuqsTestingAdapter {...adapter}>{element}</NuqsTestingAdapter>, { wrapper: Providers });
}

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

function directoryResult(page: ConsumerDirectoryPageV1) {
  return { kind: 'directory', projection: page };
}

type TypeQuery = Readonly<{ query: { data?: { type?: string } } }>;

const contentTitles = () => within(screen.getByRole('region', { name: t('public_content') }))
  .getAllByRole('heading').map((heading) => heading.textContent);
const directoryFilters = () => within(screen.getByRole('complementary', { name: t('directory_filters') }));

async function selectSort(name: string) {
  const radio = screen.getByRole('radio', { name });
  await waitFor(() => expect(radio).toBeEnabled());
  fireEvent.click(radio);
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
    dependencies: [{ targetId: 'daoyuan.core', range: '>=5.2.0 <6.0.0', interpretedTargetId: null }],
    conflicts: [],
    ineligibleComponentIds: [],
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
beforeEach(() => {
  installSynchronousAnimationFrame();
  mockedNavigation.pathname = '/workshop';
  registryQuery.mockReset();
  matches.mockReset();
  registryCollection.mockReset();
  registryRetry.mockReset().mockResolvedValue(true);
  registry = {
    status: 'ready',
    failureReason: null,
    registrySnapshotSource: 'current',
    consumerRegistry: { query: registryQuery, collection: registryCollection, packageCover: () => null, packageName: () => null, releaseIdentity: (id, version) => id === detailPackageId ? null : releaseIdentity(id, version) },
    retry: registryRetry,
    copyPinnedBytesForPreview: vi.fn(),
  };
  downloadCounts = new Map();
  vi.stubGlobal('fetch', vi.fn(serveDownloadCounts));
});

afterEach(() => {
  // Unmount before the stubs go, so no deferred read outlives them.
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/**
 * Lets committed effects finish: the window virtualizer enables itself on a microtask, and
 * animation frames run synchronously (see `beforeEach`).
 */
const settle = () => act(async () => {});

describe('consumer directory SSR first page', () => {
  it.each([
    '?query=Alpha',
    // Pagination cursors are no longer directory URL state; old cursor parameters do not affect reuse.
    '?cursor=legacy_cursor',
  ])('reuses the SSR first page with its download counts for the default scope: %s', async (searchParams) => {
    downloadCounts = new Map([['dlc:daoyuan.alpha', 12_345]]);
    registryQuery.mockReturnValue(new Promise(() => undefined));
    renderPage(<ConsumerDirectoryPage initialProjection={consumerDirectoryPageCodec.encode(
      directoryPage('dlc:daoyuan.alpha', 'Alpha SSR', '1.0.0'),
    )} />, { searchParams });

    expect(screen.getByRole('heading', { name: 'Alpha SSR' })).toBeInTheDocument();
    expect(await screen.findByLabelText(t('downloads_value', { value1: '12,345' }))).toBeInTheDocument();
  });

  it.each([
    '?query=Alpha&type=dlc',
    '?query=Alpha&tag=story',
  ])('does not reuse the SSR first page outside the default type/tag scope: %s', (searchParams) => {
    registryQuery.mockReturnValue(new Promise(() => undefined));
    renderPage(<ConsumerDirectoryPage initialProjection={consumerDirectoryPageCodec.encode(
      directoryPage('dlc:daoyuan.alpha', 'Alpha SSR', '1.0.0'),
    )} />, { searchParams });

    expect(screen.queryByRole('heading', { name: 'Alpha SSR' })).not.toBeInTheDocument();
  });

  it('reuses the publisher SSR first page', async () => {
    const publisherId = `pub_v1_${'e'.repeat(32)}`;
    const publisher = { publisherId, currentDisplayName: 'SSR Author', currentAvatarUrl: null };
    const packages = directoryPage(`mod:${publisherId}.alpha`, 'Alpha Published', '1.0.0');
    packages.items[0] = { ...packages.items[0], type: 'mod', publisher };
    downloadCounts = new Map([[packages.items[0].packageId, 7]]);
    registryQuery.mockReturnValue(new Promise(() => undefined));
    renderPage(<ConsumerPublisherPage publisherId={publisherId}
      initialProjection={consumerPublisherPageCodec.encode({ publisher, packages })} />,
    { searchParams: '?query=Alpha&type=mod&tag=story' });

    expect(screen.getByRole('heading', { name: 'Alpha Published' })).toBeInTheDocument();
    expect(await screen.findByLabelText(t('downloads_value', { value1: '7' }))).toBeInTheDocument();
  });
});

describe('publisher collection', () => {
  const publisherId = `pub_v1_${'d'.repeat(32)}`;
  const publisher = { publisherId, currentDisplayName: 'Scoped Author', currentAvatarUrl: null };

  /** An author collection of two whose Registry answers only reads scoped to that author. */
  async function renderScopedPublisher(actions = noConsumerActions) {
    const alpha = directoryPage(`mod:${publisherId}.alpha`, 'Alpha Story', '1.0.0');
    const beta = directoryPage(`mod:${publisherId}.beta`, 'Beta Character', '1.0.0');
    alpha.items[0] = { ...alpha.items[0], type: 'mod', publisher };
    beta.items[0] = { ...beta.items[0], type: 'mod', publisher,
      latestRelease: { ...beta.items[0].latestRelease, tags: ['character'] } };
    const first = { ...alpha, nextCursor: 'publisher_next' };
    registryQuery.mockImplementation((input: { kind: string; publisherId?: string }) => {
      if (input.kind !== 'publisher' || input.publisherId !== publisherId) return Promise.reject(new Error('Wrong scope'));
      return Promise.resolve({ kind: 'publisher', projection: { publisher, packages: first } });
    });
    registryCollection.mockImplementation((scope) => {
      if (!('publisherId' in scope) || scope.publisherId !== publisherId) throw new Error('Wrong scope');
      return [...alpha.items, ...beta.items];
    });
    downloadCounts = new Map([[alpha.items[0].packageId, 1], [beta.items[0].packageId, 10]]);
    renderPage(<ConsumerRegistryActionsContext.Provider value={actions}>
      <ConsumerPublisherPage publisherId={publisherId}
        initialProjection={consumerPublisherPageCodec.encode({ publisher, packages: first })} />
    </ConsumerRegistryActionsContext.Provider>,
    { hasMemory: true, resetUrlUpdateQueueOnMount: false });
    await screen.findByRole('heading', { name: 'Beta Character' });
  }

  it('lists the whole author collection under the shared random default order', async () => {
    await renderScopedPublisher();

    expect(screen.getByRole('heading', { name: 'Scoped Author' })).toBeInTheDocument();
    // Publisher and public directories share random default ordering without promising Registry order.
    expect(screen.getByRole('radio', { name: t('random_sort') })).toBeChecked();
    expect(contentTitles().slice().sort()).toEqual(['Alpha Story', 'Beta Character']);
  });

  it('sorts the full author collection by downloads', async () => {
    await renderScopedPublisher();

    await selectSort(t('sort_by_downloads'));

    await waitFor(() => expect(contentTitles()).toEqual(['Beta Character', 'Alpha Story']));
  });

  it('marks the installed scope with the works that have an update, as the public directory does', async () => {
    await renderScopedPublisher({
      ...noConsumerActions,
      installedPackageIds: new Set([`mod:${publisherId}.beta`]),
      isPackageUpdatable: () => true,
    });

    expect(screen.getAllByRole('radio', { name: t('installed_with_updates_value', { value1: 1 }) })[0]).toBeInTheDocument();
  });

  it('filters the author collection by theme without leaving the author scope', async () => {
    await renderScopedPublisher();

    fireEvent.click(directoryFilters().getByRole('radio', { name: tagLabel('character') }));

    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Alpha Story' })).not.toBeInTheDocument());
    expect(screen.getByRole('heading', { name: 'Beta Character' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Scoped Author' })).toBeInTheDocument();
  });

  it('shows the empty result for a type the author has not published, and all types restores it', async () => {
    await renderScopedPublisher();
    fireEvent.click(directoryFilters().getByRole('radio', { name: t('official_dlc') }));
    expect(await screen.findByText(t('no_matching_content'))).toBeInTheDocument();

    fireEvent.click(directoryFilters().getByRole('radio', { name: t('all_types') }));

    expect(await screen.findByRole('heading', { name: 'Beta Character' })).toBeInTheDocument();
  });
});

describe('consumer directory Registry takeover', () => {
  /**
   * Takes over the SSR page with a Registry-pinned first page, then moves the route to the DLC scope, whose
   * Registry read stays pending until the case settles it.
   */
  async function takeOverThenChangeRoute() {
    let rejectNextRoute: ((reason: unknown) => void) | undefined;
    registryQuery.mockImplementation((input: TypeQuery) => (
      input.query.data?.type === 'dlc'
        ? new Promise<never>((_, reject) => { rejectNextRoute = reject; })
        : Promise.resolve(directoryResult(directoryPage('dlc:daoyuan.registry', 'Registry Pinned', '2.0.0')))
    ));
    const view = renderPage(<ConsumerDirectoryPage initialProjection={consumerDirectoryPageCodec.encode(
      directoryPage('dlc:daoyuan.server', 'Server Initial', '1.0.0'),
    )} />);
    await screen.findByRole('heading', { name: /^Registry Pinned/ });
    view.rerender(
      <NuqsTestingAdapter searchParams="type=dlc" hasMemory>
        <ConsumerDirectoryPage initialProjection={consumerDirectoryPageCodec.encode(
          directoryPage('dlc:daoyuan.server_next', 'Server Next', '3.0.0'),
        )} />
      </NuqsTestingAdapter>,
    );
    return {
      rejectNextRoute: async (reason: unknown) => {
        await waitFor(() => expect(rejectNextRoute).toBeTypeOf('function'));
        await act(async () => rejectNextRoute?.(reason));
      },
    };
  }

  it('shows the sorting status instead of either generation while the new route loads', async () => {
    await takeOverThenChangeRoute();

    expect(screen.getByRole('status')).toHaveTextContent(t('arranging_directory_content'));
    expect(screen.queryByRole('heading', { name: /^Registry Pinned/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /^Server Next/ })).not.toBeInTheDocument();
  });

  it('fails closed instead of exposing the new SSR generation when the route read fails', async () => {
    const route = await takeOverThenChangeRoute();

    await route.rejectNextRoute(registryQueryFailure());

    const alert = screen.getByRole('alert');
    expect(within(alert).getByText(t('public_directory_temporarily_unavailable'))).toBeInTheDocument();
    expect(within(alert).getByText(t('the_directory_status_cannot_be_verified_retry_later_refreshing_the_pag')))
      .toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /^Server Next/ })).not.toBeInTheDocument();
  });

  it('retries the Registry session and shows the recovered directory', async () => {
    const route = await takeOverThenChangeRoute();
    await route.rejectNextRoute(registryQueryFailure());
    registryQuery.mockResolvedValueOnce(directoryResult(directoryPage('dlc:daoyuan.recovered', 'Retry Recovered', '4.0.0')));

    fireEvent.click(screen.getByRole('button', { name: t('reload_public_directory') }));

    expect(registryRetry).toHaveBeenCalledOnce();
    expect(await screen.findByRole('heading', { name: /^Retry Recovered/ })).toBeInTheDocument();
  });

  it('drops a late Registry result after the directory route query changes', async () => {
    let resolveFirst: ((value: unknown) => void) | undefined;
    let resolveSecond: ((value: unknown) => void) | undefined;
    registryQuery.mockImplementation((input: TypeQuery) => new Promise((resolve) => {
      if (input.query.data?.type === 'dlc') resolveSecond = resolve;
      else resolveFirst = resolve;
    }));
    const view = renderPage(<ConsumerDirectoryPage initialProjection={consumerDirectoryPageCodec.encode(
      directoryPage('dlc:daoyuan.alpha', 'Alpha', '1.0.0'),
    )} />);
    view.rerender(
      <NuqsTestingAdapter searchParams="type=dlc" hasMemory>
        <ConsumerDirectoryPage initialProjection={consumerDirectoryPageCodec.encode(
          directoryPage('dlc:daoyuan.server_beta', 'Server Beta', '1.0.0'),
        )} />
      </NuqsTestingAdapter>,
    );
    await waitFor(() => expect(resolveSecond).toBeTypeOf('function'));
    await act(async () => resolveSecond?.(directoryResult(directoryPage('dlc:daoyuan.registry_beta', 'Registry Beta', '2.0.0'))));
    expect(screen.getByRole('heading', { name: /^Registry Beta/ })).toBeInTheDocument();

    await act(async () => resolveFirst?.(directoryResult(directoryPage('dlc:daoyuan.late_alpha', 'Late Alpha', '3.0.0'))));

    expect(screen.getByRole('heading', { name: /^Registry Beta/ })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Late Alpha/ })).not.toBeInTheDocument();
  });
});

describe('consumer directory filters', () => {
  it('searches no documents with empty favorites, then searches newly visible works under All', async () => {
    const page = directoryPage('dlc:daoyuan.alpha', 'Alpha', '1.0.0');
    registryQuery.mockResolvedValue({ kind: 'directory', projection: page });
    matches.mockResolvedValue(true);
    renderPage(<ConsumerDirectoryPage initialProjection={consumerDirectoryPageCodec.encode(page)} />, {
      searchParams: '?scope=favorited&query=needle&searchMode=detailed', hasMemory: true,
    });
    await settle();

    expect(matches).not.toHaveBeenCalled();
    expect(screen.getByText(t('no_favorited_content_under_the_current_filters'))).toBeVisible();
    fireEvent.click(screen.getAllByRole('radio', { name: t('all_works') })[0]);
    expect(await screen.findByRole('heading', { name: 'Alpha' })).toBeVisible();
  });

  it('searches only hidden updates for a publisher badge and keeps failures out of the favorite results', async () => {
    const publisherId = `pub_v1_${'c'.repeat(32)}`;
    const publisher = { publisherId, currentDisplayName: 'Author', currentAvatarUrl: null };
    const [alpha, beta, gamma] = ['alpha', 'beta', 'gamma'].map((name) => `mod:${publisherId}.${name}`);
    const packages = {
      items: [alpha, beta, gamma].map((id) => ({
        ...directoryPage(id, id, '1.0.0').items[0], type: 'mod' as const, publisher,
      })),
      nextCursor: null,
    };
    const actions = { ...noConsumerActions, installedPackageIds: new Set([alpha, beta]), isPackageUpdatable: () => true };
    matches.mockImplementation(async (id) => {
      if (id === beta) throw new Error('Unavailable');
      return true;
    });
    registryQuery.mockResolvedValue({ kind: 'publisher', projection: { publisher, packages } });
    renderPage(<ConsumerRegistryActionsContext.Provider value={actions}>
      <ConsumerPublisherPage publisherId={publisherId} initialProjection={consumerPublisherPageCodec.encode({ publisher, packages })} />
    </ConsumerRegistryActionsContext.Provider>, { searchParams: '?scope=favorited&query=needle&searchMode=detailed' });
    await settle();

    expect(matches.mock.calls.map(([id]) => id)).toEqual([alpha, beta]);
    expect(screen.getAllByRole('radio', { name: t('installed_with_updates_value', { value1: 1 }) })[0]).toBeInTheDocument();
    expect(screen.getByText(t('no_favorited_content_under_the_current_filters'))).toBeVisible();
    expect(screen.queryByRole('button', { name: t('retry_failed_items') })).not.toBeInTheDocument();
  });

  function renderUnpinnedEntrySearch() {
    renderPage(<ConsumerDirectoryPage initialProjection={consumerDirectoryPageCodec.encode(
      directoryPage('dlc:daoyuan.alpha', 'Alpha', '1.0.0'),
    )} />, { searchParams: '?query=needle&searchMode=detailed' });
  }

  it('shows an entry search as running, not empty, until the page is pinned', async () => {
    const page = directoryPage('dlc:daoyuan.alpha', 'Alpha', '1.0.0');
    let pin!: (result: unknown) => void;
    registryQuery.mockReturnValue(new Promise((resolve) => { pin = resolve; }));
    matches.mockResolvedValue(true);
    renderUnpinnedEntrySearch();
    await settle();

    expect(screen.getByText(t('searching_entries'))).toBeVisible();
    expect(screen.queryByText(t('no_matching_content'))).not.toBeInTheDocument();
    expect(matches).not.toHaveBeenCalled();

    await act(async () => { pin(directoryResult(page)); });
    expect(await screen.findByRole('heading', { name: 'Alpha' })).toBeVisible();
  });

  it('reports an entry search as incomplete when the page cannot be pinned', async () => {
    registryQuery.mockRejectedValue(registryQueryFailure());
    renderUnpinnedEntrySearch();

    expect(await screen.findByText(t('some_entries_could_not_be_searched'))).toBeVisible();
    expect(screen.queryByText(t('no_matching_content'))).not.toBeInTheDocument();
  });

  it('keeps directory filters available while registry data is loading', async () => {
    registryQuery.mockReturnValue(new Promise(() => undefined));
    renderPage(<ConsumerDirectoryPage initialProjection={consumerDirectoryPageCodec.encode(
      directoryPage('dlc:daoyuan.alpha', 'Alpha', '1.0.0'),
    )} />);
    await settle();

    expect(directoryFilters().getByRole('radio', { name: t('all_types') })).toBeChecked();
    expect(directoryFilters().getByRole('radio', { name: t('all_themes') })).toBeChecked();
  });

  function renderEmptySearch() {
    registryQuery.mockReturnValue(new Promise(() => undefined));
    renderPage(<ConsumerDirectoryPage initialProjection={consumerDirectoryPageCodec.encode(
      directoryPage('dlc:daoyuan.alpha', 'Alpha', '1.0.0'),
    )} />, { searchParams: '?query=Nothing%20here', hasMemory: true });
  }

  it('summarizes an active search as a removable chip above the empty result', async () => {
    renderEmptySearch();
    await settle();

    expect(screen.getByRole('heading', { level: 1, name: t('public_directory') })).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: t('active_filters') })).getByRole('button', {
      name: t('remove_filter_value', { value1: t('quoted_search_query', { value1: 'Nothing here' }) }),
    })).toBeInTheDocument();
    expect(screen.getByText(t('no_matching_content'))).toBeInTheDocument();
  });

  it('recovers an empty result by clearing filters from the empty state', async () => {
    renderEmptySearch();
    await settle();

    fireEvent.click(screen.getByRole('button', { name: t('clear_filter_selection') }));

    expect(await screen.findByRole('heading', { name: 'Alpha' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: t('active_filters') })).not.toBeInTheDocument();
  });

  it.each([
    [1, 'work_count_one'],
    [2, 'work_count_other'],
  ] as const)('counts %i visible work(s) beside the directory lead', async (count, unitKey) => {
    const page = directoryPage('dlc:daoyuan.alpha', 'Alpha', '1.0.0');
    if (count === 2) page.items.push(directoryPage('dlc:daoyuan.beta', 'Beta', '1.0.0').items[0]);
    registryQuery.mockReturnValue(new Promise(() => undefined));
    renderPage(<ConsumerDirectoryPage initialProjection={consumerDirectoryPageCodec.encode(page)} />);
    await settle();

    expect(screen.getByText(t('official_dlc_and_community_mod'), { exact: false }))
      .toHaveTextContent(new RegExp(`${count}\\s+${t(unitKey)}$`, 'u'));
  });
});

describe('consumer directory collection', () => {
  const first = { ...directoryPage('dlc:daoyuan.first', 'First Page', '1.0.0'), nextCursor: 'page_two' };
  const second = directoryPage('dlc:daoyuan.second', 'Second Page', '1.0.0');
  const page = <ConsumerDirectoryPage initialProjection={consumerDirectoryPageCodec.encode(first)} />;

  /** A prerendered first page of a two-page catalog whose Registry is still loading until the case readies it. */
  async function renderLoadingRegistry() {
    downloadCounts = new Map([['dlc:daoyuan.first', 1], ['dlc:daoyuan.second', 9]]);
    registryQuery.mockResolvedValue(directoryResult(first));
    registryCollection.mockReturnValue([...first.items, ...second.items]);
    registry = { ...registry, status: 'loading', registrySnapshotSource: null };
    const adapter: AdapterProps = { hasMemory: true, resetUrlUpdateQueueOnMount: false };
    const view = renderPage(page, adapter);
    await screen.findByRole('heading', { name: /^First Page/, hidden: true });
    return {
      loadRegistry: async () => {
        registry = { ...registry, status: 'ready', registrySnapshotSource: 'current' };
        view.rerender(<NuqsTestingAdapter {...adapter}>{page}</NuqsTestingAdapter>);
        await screen.findByRole('heading', { name: /^Second Page/ });
      },
    };
  }

  it('holds the first page behind the sorting reveal while the Registry loads', async () => {
    await renderLoadingRegistry();

    // Random ordering requires the full set; later additions would otherwise reorder visible entries.
    expect(screen.getByText(t('arranging_directory_content'))).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /^First Page/, hidden: true })).not.toBeVisible();
  });

  it('keeps filter and sort controls interactive while the Registry loads', async () => {
    await renderLoadingRegistry();

    expect(directoryFilters().getByRole('radio', { name: t('all_themes') })).toBeChecked();
    expect(screen.getByRole('radio', { name: t('random_sort') })).toBeChecked();
    expect(screen.getByRole('radio', { name: t('sort_by_downloads') })).toBeDisabled();
  });

  it('reveals the whole collection once the Registry is ready', async () => {
    const directory = await renderLoadingRegistry();

    await directory.loadRegistry();

    expect(screen.getByRole('heading', { name: /^First Page/ })).toBeVisible();
    // Each item shares the page random total order, without preserving Registry order.
    expect(contentTitles().slice().sort()).toEqual(['First Page', 'Second Page']);
  });

  it('reads the collection of the selected theme', async () => {
    registryQuery.mockResolvedValue(directoryResult(first));
    registryCollection.mockReturnValue([...first.items, ...second.items]);
    renderPage(page, { searchParams: '?tag=story', hasMemory: true });

    await screen.findByRole('heading', { name: /^Second Page/ });

    expect(registryCollection).toHaveBeenCalledWith({ type: 'all', tag: 'story' });
    expect(directoryFilters().getByRole('radio', { name: tagLabel('story') })).toBeChecked();
  });

  it.each([
    [t('sort_by_downloads'), ['Second Page', 'First Page']],
    [t('sort_by_publication_date'), ['First Page', 'Second Page']],
  ])('orders the complete collection when %s is chosen', async (sortName, expected) => {
    const directory = await renderLoadingRegistry();
    await directory.loadRegistry();

    await selectSort(sortName);

    await waitFor(() => expect(contentTitles()).toEqual(expected));
  });

  it.each([
    [t('sort_by_publication_date'), 'latest'],
    [t('sort_by_downloads'), 'downloads'],
  ])('writes %s to the URL and never a page cursor', async (sortName, sortParameter) => {
    const onUrlUpdate = vi.fn();
    const first = directoryPage('dlc:daoyuan.first', 'First Page', '1.0.0');
    registryQuery.mockResolvedValue(directoryResult(first));
    renderPage(<ConsumerDirectoryPage initialProjection={consumerDirectoryPageCodec.encode(first)} />,
      { hasMemory: true, resetUrlUpdateQueueOnMount: false, onUrlUpdate });
    await screen.findByRole('heading', { name: 'First Page' });
    const lastSearchParams = () => onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams | undefined;

    await selectSort(sortName);

    await waitFor(() => expect(lastSearchParams()?.get('sort')).toBe(sortParameter));
    // The directory is a complete virtual list with no page position to write back.
    expect(lastSearchParams()?.has('cursor')).toBe(false);
  });

  /** A first page whose collection cannot be read until the case lets it through. */
  async function renderFailedCollection() {
    const collection = { available: false };
    registryQuery.mockResolvedValue(directoryResult(first));
    registryCollection.mockImplementation(() => {
      if (!collection.available) throw registryQueryFailure();
      return [...first.items, ...second.items];
    });
    renderPage(page);
    await screen.findByRole('button', { name: t('retry_loading') });
    return collection;
  }

  it('keeps the first page readable when the rest cannot be read', async () => {
    await renderFailedCollection();

    expect(screen.getByRole('alert')).toHaveTextContent(t('remaining_content_temporarily_unavailable'));
    expect(screen.getByRole('heading', { name: 'First Page' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: t('sort_by_downloads') })).toBeDisabled();
  });

  it('retries a failed read without duplicating the first page', async () => {
    const collection = await renderFailedCollection();
    collection.available = true;

    fireEvent.click(screen.getByRole('button', { name: t('retry_loading') }));

    expect(await screen.findByRole('heading', { name: 'Second Page' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: 'First Page' })).toHaveLength(1);
  });
});

describe('pinned not-found recovery', () => {
  it('recovers an RSC 404 from the older Registry-pinned publisher Index', async () => {
    const publisherId = `pub_v1_${'a'.repeat(32)}`;
    registryQuery.mockResolvedValue({
      kind: 'publisher',
      projection: {
        publisher: { publisherId, currentDisplayName: 'Pinned Publisher', currentAvatarUrl: null },
        packages: { items: [], nextCursor: null },
      },
    });
    renderPage(<ConsumerPublisherPage initialProjection={null} publisherId={publisherId} />);

    expect(await screen.findByRole('heading', { name: 'Pinned Publisher' })).toBeInTheDocument();
    expect(screen.queryByText(t('public_content_not_found'))).not.toBeInTheDocument();
  });

  it('offers a retry instead of a 404 when pinned recovery fails', async () => {
    const publisherId = `pub_v1_${'b'.repeat(32)}`;
    registryQuery.mockRejectedValue(registryQueryFailure());
    renderPage(<ConsumerPublisherPage initialProjection={null} publisherId={publisherId} />);

    expect(await screen.findByRole('button', { name: t('reload_public_directory') })).toBeInTheDocument();
    expect(screen.queryByText(t('public_content_not_found'))).not.toBeInTheDocument();
  });

  it.each([
    ['latest-package', <ConsumerPackagePage key="package" initialProjection={null} packageId={detailPackageId} />, packageProjection.data],
    ['exact-release', <ConsumerExactReleasePage key="exact" initialProjection={null} packageId={detailPackageId} version="2.0.0" />, exactProjection.data],
  ] as const)('recovers a %s 404 from the Registry-pinned Index with its download count', async (kind, page, projection) => {
    downloadCounts = new Map([[detailPackageId, 11]]);
    registryQuery.mockResolvedValue({ kind, projection });
    renderPage(page);

    expect(await screen.findByRole('heading', { name: releaseSummary.displayName })).toBeInTheDocument();
    expect(await screen.findByLabelText(t('downloads_value', { value1: '11' }))).toBeInTheDocument();
  });

  it('atomically replaces stale SSR detail with pinned not-found', async () => {
    registryQuery.mockResolvedValue({ kind: 'not-found', resource: 'package' });
    renderPage(<ConsumerPackagePage initialProjection={packageProjection} packageId={detailPackageId} />);
    expect(screen.getByRole('heading', { name: releaseSummary.displayName })).toBeInTheDocument();

    expect(await screen.findByText(t('public_content_not_found'))).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: releaseSummary.displayName })).not.toBeInTheDocument();
  });

  it.each([
    {
      pathname: '/workshop/publishers/pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      result: {
        kind: 'publisher' as const,
        projection: {
          publisher: {
            publisherId: `pub_v1_${'a'.repeat(32)}`,
            currentDisplayName: 'Path Publisher',
            currentAvatarUrl: null,
          },
          packages: { items: [], nextCursor: null },
        },
      },
      heading: 'Path Publisher',
    },
    {
      pathname: '/workshop/packages/dlc%3Adaoyuan.recovery',
      result: { kind: 'latest-package' as const, projection: packageProjection.data },
      heading: 'Recovered Release',
    },
    {
      pathname: '/workshop/packages/dlc%3Adaoyuan.recovery/releases/2.0.0',
      result: { kind: 'exact-release' as const, projection: exactProjection.data },
      heading: 'Recovered Release',
    },
  ])('routes pinned recovery for $pathname', async ({ pathname, result, heading }) => {
    mockedNavigation.pathname = pathname;
    registryQuery.mockResolvedValue(result);
    renderPage(<ConsumerNotFoundRecovery />);

    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
  });
});

describe('server-rendered cover', () => {
  const initialCover = {
    url: 'https://content.example.test/packages/recovery/cover.webp',
    width: 600,
    height: 800,
    blurDataURL: 'data:image/webp;base64,AAAA',
  };

  it.each([
    ['package', <ConsumerPackagePage key="package" initialProjection={packageProjection} initialCover={initialCover} packageId={detailPackageId} />],
    ['release', <ConsumerExactReleasePage key="release" initialProjection={exactProjection} initialCover={initialCover} packageId={detailPackageId} version="2.0.0" />],
  ])('is in the first HTML of the %s page, before any Registry is loaded', (_, page) => {
    registry = { ...registry, status: 'loading', registrySnapshotSource: null };

    expect(renderToString(<Providers>{page}</Providers>)).toContain(initialCover.url);
  });
});

describe('package links slot', () => {
  const withLinks: ConsumerRegistryActions = {
    ...noConsumerActions,
    slots: {
      ...noConsumerActions.slots,
      PackageLinks: ({ packageId }) => <a href={`/elsewhere/${packageId}`}>Package elsewhere</a>,
    },
  };
  const withoutInstallableRelease = consumerPackagePageCodec.encode({
    detail: { packageId: detailPackageId, type: 'dlc', publisher: null, latestRelease: null },
    history: { ...releaseHistory, releases: [{ ...releaseSummary, availability: 'yanked' }] },
  });

  it.each([
    ['an installable latest release', packageProjection],
    ['no installable release', withoutInstallableRelease],
  ])('places the package links on the latest-package page with %s', async (_, initialProjection) => {
    registryQuery.mockReturnValue(new Promise(() => undefined));
    renderPage(
      <ConsumerRegistryActionsContext.Provider value={withLinks}>
        <ConsumerPackagePage initialProjection={initialProjection} packageId={detailPackageId} />
      </ConsumerRegistryActionsContext.Provider>,
    );
    await settle();

    expect(screen.getByRole('link', { name: 'Package elsewhere' }))
      .toHaveAttribute('href', `/elsewhere/${detailPackageId}`);
  });

  it('leaves the package links off the exact-release page', async () => {
    registryQuery.mockReturnValue(new Promise(() => undefined));
    renderPage(
      <ConsumerRegistryActionsContext.Provider value={withLinks}>
        <ConsumerExactReleasePage initialProjection={exactProjection} packageId={detailPackageId} version="2.0.0" />
      </ConsumerRegistryActionsContext.Provider>,
    );
    await settle();

    expect(screen.getByRole('heading', { name: releaseSummary.displayName })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Package elsewhere' })).not.toBeInTheDocument();
  });
});

describe('share slot', () => {
  const withShare: ConsumerRegistryActions = {
    ...noConsumerActions,
    slots: {
      ...noConsumerActions.slots,
      ShareAction: ({ packageId, version }) => <button type="button">{`Share ${packageId}@${version ?? 'latest'}`}</button>,
    },
  };

  it.each([
    ['the package', 'latest', <ConsumerPackagePage key="package" initialProjection={packageProjection} packageId={detailPackageId} />],
    ['the exact release', '2.0.0', <ConsumerExactReleasePage key="release" initialProjection={exactProjection} packageId={detailPackageId} version="2.0.0" />],
  ])('offers %s its page shows', async (_, version, page) => {
    registryQuery.mockReturnValue(new Promise(() => undefined));
    renderPage(<ConsumerRegistryActionsContext.Provider value={withShare}>{page}</ConsumerRegistryActionsContext.Provider>);
    await settle();

    expect(screen.getByRole('button', { name: `Share ${detailPackageId}@${version}` })).toBeInTheDocument();
  });
});

describe('directory route fallbacks', () => {
  it.each([
    ['public directory', ConsumerDirectoryPageFallback, t('public_directory')],
    ['publisher', ConsumerPublisherPageFallback, t('publisher_s_packages')],
  ])('renders the %s chrome around the pending loader before the client page takes over', (_, Fallback, heading) => {
    render(<Fallback />);

    expect(screen.getByRole('complementary', { name: t('directory_filters') })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(t('arranging_directory_content'));
  });
});
