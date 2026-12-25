/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stubInertResizeObserver } from '@daoyuan/config/testing/resize-observer';
import { installSynchronousAnimationFrame } from '@daoyuan/config/testing/install-synchronous-animation-frame';
import { AppEntranceBootstrap, AppEntranceOverlay } from '@daoyuan/ui/app-entrance';
import { useDocumentShuffleSeed } from '@daoyuan/ui/use-document-shuffle-seed';
import { renderToStaticMarkup } from 'react-dom/server';

import type { PublicPackageListItemV1 } from '@daoyuan/registry/domain/contracts';
import { packageDownloadCountsCodec } from '@daoyuan/registry/domain';
import { registryMessages } from '@daoyuan/registry/messages';
import {
  WorkshopConsumerRegistryContext,
  type WorkshopConsumerRegistryContextValue,
} from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';

import { ConsumerPackageDirectory } from './ConsumerPackageDirectory';

const t = (key: keyof typeof registryMessages.en, parameters?: MessageParameters) =>
  translate(registryMessages, 'en', key, parameters);

const STAGES = { resources: 'Loading resources', startup: 'Starting up', content: 'Preparing content' } as const;

// The seed is null only in the hydration frame (useSyncExternalStore's server snapshot), which jsdom cannot
// hold open. Use the real document seed and pin null only for that frame.
vi.mock('@daoyuan/ui/use-document-shuffle-seed', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@daoyuan/ui/use-document-shuffle-seed')>();
  return { useDocumentShuffleSeed: vi.fn(actual.useDocumentShuffleSeed) };
});

function hydrationFrame() {
  vi.mocked(useDocumentShuffleSeed).mockReturnValue(null);
}

const items: PublicPackageListItemV1[] = [{
  packageId: 'dlc:daoyuan.branch_selection',
  type: 'dlc',
  publisher: null,
  thumbnail: null,
  latestRelease: {
    version: '1.0.0',
    displayName: '分支选择测试内容',
    summary: '覆盖下载量深链水合帧的目录条目。',
    tags: [],
    publishedAt: '2026-09-18T00:00:00.000Z',
  },
} as PublicPackageListItemV1];
const cardTitle = '分支选择测试内容';

/**
 * The Workshop download-count API. `hold` keeps requests pending until `answerHeldRequests`, `fail` answers
 * 404 (no automatic retry), and `serve` answers with `counts`, omitting packages it has no count for.
 */
const countApi = {
  mode: 'serve' as 'hold' | 'serve' | 'fail',
  counts: new Map<string, number>(),
  held: [] as (() => void)[],
};

function countResponse(input: Parameters<typeof globalThis.fetch>[0]): Response {
  if (countApi.mode === 'fail') return new Response(null, { status: 404 });
  const ids = new URL(String(input), 'http://localhost').searchParams.getAll('packageId');
  return Response.json(packageDownloadCountsCodec.encode({
    asOf: new Date().toISOString(),
    items: ids.flatMap((packageId) => {
      const downloadCount = countApi.counts.get(packageId);
      return downloadCount === undefined ? [] : [{ packageId, downloadCount }];
    }),
  }));
}

function serveCounts(mode: typeof countApi.mode, counts: Readonly<Record<string, number>> = {}) {
  countApi.mode = mode;
  countApi.counts = new Map(Object.entries(counts));
}

async function answerHeldRequests(counts: Readonly<Record<string, number>>) {
  serveCounts('serve', counts);
  await act(async () => { countApi.held.splice(0).forEach((answer) => answer()); });
  await settle();
}

let registry: WorkshopConsumerRegistryContextValue;

function Providers({ children }: Readonly<{ children: ReactNode }>) {
  return <WorkshopConsumerRegistryContext.Provider value={registry}>{children}</WorkshopConsumerRegistryContext.Provider>;
}

type CollectionState = Readonly<{ loading?: boolean; failed?: boolean; onRetry?: () => void }>;

function directory(sort: 'random' | 'downloads' | 'latest', collection: CollectionState = {}, list = items) {
  return <ConsumerPackageDirectory
    items={list}
    sort={sort}
    onSortChange={() => undefined}
    collectionLoading={collection.loading ?? false}
    collectionFailed={collection.failed ?? false}
    onRetryCollection={collection.onRetry}
    title={t('directory_content')}
    titleId="workshop-directory-title"
  />;
}

/** Start the site preloader the way every document load does, then hydrate the root layout's overlay. */
function startDocumentEntrance() {
  const markup = renderToStaticMarkup(<AppEntranceBootstrap />);
  new Function(new DOMParser().parseFromString(markup, 'text/html').querySelector('script')?.textContent ?? '')();
  render(<AppEntranceOverlay brand="Daoyuan" label="Loading Daoyuan Workshop" stages={STAGES} />);
}

/**
 * The preloader's state has no accessible hook: the overlay's visibility is CSS on this <html> attribute, and
 * app stylesheets select on its values, so they are a cross-package contract.
 */
function entranceState() {
  return document.documentElement.getAttribute('data-app-entrance');
}

/**
 * Lets committed effects finish: the virtualizer enables itself and the entrance judges readiness on
 * microtasks, and animation frames run synchronously (see `beforeEach`).
 */
const settle = () => act(async () => {});

const retryButton = () => screen.getByRole('button', { name: t('retry_download_counts') });

async function renderDirectory(sort: 'random' | 'downloads' | 'latest', collection: CollectionState = {}, list = items) {
  const view = render(directory(sort, collection, list), { wrapper: Providers });
  await settle();
  return view;
}

beforeEach(() => {
  installSynchronousAnimationFrame();
  stubInertResizeObserver();
  registry = {
    status: 'ready',
    failureReason: null,
    registrySnapshotSource: 'current',
    consumerRegistry: { query: vi.fn(), collection: vi.fn(), packageCover: vi.fn() },
    releaseContent: { matchesEntries: vi.fn(), open: vi.fn(), query: vi.fn() },
    retry: vi.fn(),
    copyPinnedBytesForPreview: vi.fn(),
    cardManifest: vi.fn(),
  };
  serveCounts('serve', { [items[0].packageId]: 12 });
  countApi.held = [];
  vi.stubGlobal('fetch', vi.fn((input: Parameters<typeof globalThis.fetch>[0]) => new Promise<Response>((resolve) => {
    const answer = () => resolve(countResponse(input));
    if (countApi.mode === 'hold') countApi.held.push(answer);
    else answer();
  })));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.mocked(useDocumentShuffleSeed).mockReset();
  window.sessionStorage.clear();
  document.documentElement.removeAttribute('data-app-entrance');
  document.documentElement.removeAttribute('style');
});

describe('consumer package directory site preloader', () => {
  it('holds the site preloader until the arranged grid has a measured virtual window', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, 0, this.closest('[hidden]') ? 0 : 900, 400);
    });
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(400);
    startDocumentEntrance();
    const view = await renderDirectory('random', { loading: true });
    expect(entranceState()).toBe('pending');

    view.rerender(directory('random'));
    await settle();
    expect(entranceState()).toBe('pending');
    // jsdom has no ResizeObserver layout delivery when hidden is removed.
    fireEvent(window, new Event('resize'));
    await settle();

    expect(entranceState()).toBe('entering');
    expect(screen.getByText(cardTitle)).toBeVisible();
  });

  it('releases an empty gallery directory without waiting for a virtual window', async () => {
    startDocumentEntrance();

    await renderDirectory('latest', {}, []);

    expect(entranceState()).toBe('entering');
    expect(screen.getByText(t('the_public_directory_is_empty'))).toBeVisible();
  });

  it('releases the site preloader so a download-count failure keeps its retry reachable', async () => {
    startDocumentEntrance();
    serveCounts('fail');

    await renderDirectory('downloads');

    expect(entranceState()).toBe('dismissed');
    expect(retryButton()).toBeEnabled();
  });

  it('releases the site preloader when collecting a nonempty download-sorted directory fails', async () => {
    startDocumentEntrance();
    const view = await renderDirectory('downloads', { loading: true });
    expect(entranceState()).toBe('pending');

    view.rerender(directory('downloads', { failed: true }));
    await settle();

    expect(entranceState()).toBe('dismissed');
    expect(screen.getByText(cardTitle)).toBeVisible();
  });
});

describe('consumer package directory order reveal', () => {
  it.each([
    ['downloads', 'with counts pending', 'hold', {}, 'loading_download_counts'],
    ['random', 'while the collection loads', 'serve', { loading: true }, 'arranging_directory_content'],
    ['random', 'while the collection loads after counts fail', 'fail', { loading: true }, 'arranging_directory_content'],
  ] as const)('withholds %s order %s', async (sort, _, counts, collection, status) => {
    serveCounts(counts, { [items[0].packageId]: 12 });

    await renderDirectory(sort, collection);

    expect(screen.getByRole('status')).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent(t(status));
    expect(screen.getByText(cardTitle)).not.toBeVisible();
  });

  it.each(['random', 'downloads', 'latest'] as const)('shows the first page in Registry order while a %s document hydrates', async (sort) => {
    hydrationFrame();
    startDocumentEntrance();

    await renderDirectory(sort, { loading: true });

    expect(screen.getByRole('link', { name: cardTitle })).toBeVisible();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    // The site preloader keeps covering it until the visit's own order is ready.
    expect(entranceState()).toBe('pending');
  });

  it('reveals downloads order once its counts arrive', async () => {
    serveCounts('hold');
    await renderDirectory('downloads');
    expect(screen.getByText(cardTitle)).not.toBeVisible();

    await answerHeldRequests({ [items[0].packageId]: 12 });

    await waitFor(() => expect(screen.getByText(cardTitle)).toBeVisible());
  });

  it('reveals random order once the collection completes', async () => {
    const view = await renderDirectory('random', { loading: true });
    expect(screen.getByText(cardTitle)).not.toBeVisible();

    view.rerender(directory('random'));
    await settle();

    expect(screen.getByText(cardTitle)).toBeVisible();
  });

  it('reveals the random collection it has when the walk fails', async () => {
    await renderDirectory('random', { failed: true });

    // Failure can reveal the available random subset while retaining the retry action below.
    expect(screen.queryByText(t('arranging_directory_content'))).not.toBeInTheDocument();
    expect(screen.getByText(cardTitle)).toBeVisible();
  });

  it('shows the latest order without waiting for the collection', async () => {
    await renderDirectory('latest', { loading: true });

    // Registry ordering only appends, so the initial page need not wait for the complete collection.
    expect(screen.queryByText(t('arranging_directory_content'))).not.toBeInTheDocument();
    expect(screen.getByText(cardTitle)).toBeVisible();
  });
});

describe('consumer package directory partial download ranking', () => {
  // A work this page's pinned Registry generation lists, but the current Registry has since withdrawn.
  const withdrawn = {
    ...items[0],
    packageId: 'dlc:daoyuan.withdrawn',
    latestRelease: { ...items[0].latestRelease, displayName: 'Withdrawn work' },
  };
  const cardTitles = () => screen.getAllByRole('article').map((article) => (
    within(article).getByRole('heading').textContent
  ));

  it('keeps the works browsable in Registry order when the counts leave a withdrawn work out', async () => {
    serveCounts('serve', { [items[0].packageId]: 5 });

    await renderDirectory('downloads', {}, [withdrawn, ...items]);

    // Reading the same counts again cannot help, so the action refreshes instead of retrying.
    expect(screen.getByRole('tooltip')).toHaveTextContent(t('the_list_is_out_of_date'));
    expect(screen.getByRole('button', { name: t('refresh_page') })).toBeEnabled();
    expect(screen.queryByRole('button', { name: t('retry_download_counts') })).not.toBeInTheDocument();
    // Registry order, not a ranking that counts the withdrawn work as zero downloads.
    expect(cardTitles()).toEqual([withdrawn.latestRelease.displayName, cardTitle]);
  });

  it('keeps a partly loaded directory in Registry order without claiming a ranking', async () => {
    serveCounts('serve', { [items[0].packageId]: 5, [withdrawn.packageId]: 0 });

    const onRetry = vi.fn();
    await renderDirectory('downloads', { failed: true, onRetry }, [withdrawn, ...items]);
    expect(screen.getByRole('tooltip')).toHaveTextContent(t('some_works_did_not_load'));
    expect(cardTitles()).toEqual([withdrawn.latestRelease.displayName, cardTitle]);

    fireEvent.click(screen.getByRole('button', { name: t('retry_loading') }));

    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('offers no action while the page recovers the collection elsewhere', async () => {
    await renderDirectory('downloads', { failed: true });

    expect(screen.getByRole('tooltip')).toHaveTextContent(t('some_works_did_not_load'));
    expect(screen.queryByRole('button', { name: t('retry_loading') })).not.toBeInTheDocument();
  });

  it('keeps the works in Registry order after a failed count request until a retry can rank them', async () => {
    serveCounts('fail');
    await renderDirectory('downloads', {}, [withdrawn, ...items]);
    expect(screen.getByRole('tooltip')).toHaveTextContent(t('download_counts_did_not_load'));
    expect(screen.getByText(/Operation: get_package_counts/u)).toBeInTheDocument();
    expect(cardTitles()).toEqual([withdrawn.latestRelease.displayName, cardTitle]);
    serveCounts('serve', { [items[0].packageId]: 5, [withdrawn.packageId]: 0 });

    fireEvent.click(retryButton());

    await waitFor(() => expect(cardTitles()).toEqual([cardTitle, withdrawn.latestRelease.displayName]));
    expect(screen.queryByRole('button', { name: t('retry_download_counts') })).not.toBeInTheDocument();
  });

  it('keeps the works readable and sends one request while a retry waits', async () => {
    serveCounts('fail');
    await renderDirectory('downloads');
    serveCounts('hold');
    fireEvent.click(retryButton());
    await waitFor(() => expect(retryButton()).toHaveAttribute('aria-disabled', 'true'));

    fireEvent.click(retryButton());
    await settle();

    expect(countApi.held).toHaveLength(1);
    expect(screen.getByText(cardTitle)).toBeVisible();
  });

  it('leaves another chosen sort without an action when the counts fail', async () => {
    serveCounts('fail');

    await renderDirectory('latest');

    expect(screen.getByRole('radio', { name: t('sort_by_downloads') })).toBeEnabled();
    expect(screen.queryByRole('button', { name: t('retry_download_counts') })).not.toBeInTheDocument();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });
});
