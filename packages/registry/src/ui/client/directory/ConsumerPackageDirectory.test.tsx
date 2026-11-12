/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';
import { AppEntranceBootstrap, AppEntranceOverlay } from '@daoyuan/ui/app-entrance';
import { useDocumentShuffleSeed } from '@daoyuan/ui/use-document-shuffle-seed';
import { renderToStaticMarkup } from 'react-dom/server';

import type { PublicPackageListItemV1 } from '@daoyuan/registry/domain/contracts';

import { ConsumerPackageDirectory } from './ConsumerPackageDirectory';
import { usePackageDownloadCounts } from '../use-package-download-counts';

const STAGES = { resources: 'Loading resources', startup: 'Starting up', content: 'Preparing content' } as const;

// useSyncExternalStore snapshot semantics own the seed transition from null to uint32.
// Pin this boundary to drive both pending hydration and ready-seed states.
vi.mock('@daoyuan/ui/use-document-shuffle-seed', () => ({
  useDocumentShuffleSeed: vi.fn<() => number | null>(),
}));
// Download counts have pending, ready and failed states with distinct blocking/recovery paths.
// Pin that boundary rather than depend on live request results.
vi.mock('../use-package-download-counts', () => ({
  usePackageDownloadCounts: vi.fn(),
}));

function mockSeed(seed: number | null) {
  vi.mocked(useDocumentShuffleSeed).mockReturnValue(seed);
}

function mockCounts(
  state: Readonly<{ ready?: number; failed?: boolean }> = {},
  retry: () => void = () => undefined,
) {
  vi.mocked(usePackageDownloadCounts).mockReturnValue({
    counts: state.ready === undefined ? null : new Map([[items[0].packageId, state.ready]]),
    failed: state.failed ?? false,
    retry,
  });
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

type CollectionState = Readonly<{ loading?: boolean; failed?: boolean }>;

function directory(sort: 'random' | 'downloads' | 'latest', collection: CollectionState = {}) {
  return <ConsumerPackageDirectory
    items={items}
    sort={sort}
    onSortChange={() => undefined}
    collectionLoading={collection.loading ?? false}
    collectionFailed={collection.failed ?? false}
    title="Directory content"
    titleId="workshop-directory-title"
  />;
}

/** Start the site preloader the way every document load does, then hydrate the root layout's overlay. */
function startDocumentEntrance() {
  const markup = renderToStaticMarkup(<AppEntranceBootstrap />);
  new Function(new DOMParser().parseFromString(markup, 'text/html').querySelector('script')?.textContent ?? '')();
  render(<AppEntranceOverlay brand="Daoyuan" label="Loading Daoyuan Workshop" stages={STAGES} />);
}

/** App stylesheets select on this <html> attribute, so its values are a cross-package contract. */
function entranceState() {
  return document.documentElement.getAttribute('data-app-entrance');
}

async function renderDirectory(sort: 'random' | 'downloads' | 'latest', collection: CollectionState = {}) {
  const view = render(directory(sort, collection));
  await flushPendingUpdates();
  return view;
}

describe('consumer package directory branch selection', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.mocked(useDocumentShuffleSeed).mockReset();
    vi.mocked(usePackageDownloadCounts).mockReset();
    window.sessionStorage.clear();
    document.documentElement.removeAttribute('data-app-entrance');
    document.documentElement.removeAttribute('style');
  });

  it('holds the site preloader until the arranged grid has a measured virtual window', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, 0, this.closest('[hidden]') ? 0 : 900, 400);
    });
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(400);
    startDocumentEntrance();
    mockSeed(0x0bad_c0de);
    mockCounts({ ready: 12 });
    const view = await renderDirectory('random', { loading: true });
    expect(entranceState()).toBe('pending');

    view.rerender(directory('random'));
    await flushPendingUpdates();
    expect(entranceState()).toBe('pending');
    // jsdom has no ResizeObserver layout delivery when hidden is removed.
    fireEvent(window, new Event('resize'));
    await flushPendingUpdates();
    expect(entranceState()).toBe('entering');
    expect(screen.getByText('分支选择测试内容')).toBeVisible();
  });

  it('releases an empty gallery directory without waiting for a virtual window', async () => {
    startDocumentEntrance();
    mockSeed(0x0bad_c0de);
    mockCounts({ ready: 0 });
    render(<ConsumerPackageDirectory items={[]} sort="latest"
      onSortChange={() => undefined} title="Directory content" titleId="directory-title" />);
    await flushPendingUpdates();
    expect(entranceState()).toBe('entering');
    expect(screen.getByText('The public directory is empty')).toBeVisible();
  });

  it('releases the site preloader so a download-count failure keeps its retry reachable', async () => {
    startDocumentEntrance();
    mockSeed(0x0bad_c0de);
    mockCounts({ failed: true });
    await renderDirectory('downloads');

    expect(entranceState()).toBe('dismissed');
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('releases the site preloader when collecting a nonempty download-sorted directory fails', async () => {
    startDocumentEntrance();
    mockSeed(0x0bad_c0de);
    mockCounts({ ready: 12 });
    const view = await renderDirectory('downloads', { loading: true });
    expect(entranceState()).toBe('pending');

    view.rerender(directory('downloads', { failed: true }));
    await flushPendingUpdates();

    expect(entranceState()).toBe('dismissed');
    // An incomplete collection still cannot claim to be ranked by download count.
    expect(screen.getByText('分支选择测试内容')).not.toBeVisible();
  });

  it.each([
    ['downloads', null, {}, {}],
    ['downloads', 0x0bad_c0de, {}, {}],
    ['random', null, { ready: 12 }, {}],
    ['random', 0x0bad_c0de, { ready: 12 }, { loading: true }],
    ['random', 0x0bad_c0de, { failed: true }, { loading: true }],
  ] as const)('withholds %s order until both seed and required resources are ready: %s %j %j', async (sort, seed, counts, collection) => {
    mockSeed(seed);
    mockCounts(counts);
    await renderDirectory(sort, collection);
    expect(screen.getByRole('status')).toBeVisible();
    expect(screen.getByText('分支选择测试内容')).not.toBeVisible();
    if (seed === null) expect(screen.getByRole('status')).toHaveTextContent(/Arranging directory/i);
  });

  it.each(['downloads', 'random'] as const)('reveals %s once its required resources arrive', async (sort) => {
    mockSeed(0x0bad_c0de);
    mockCounts();
    const view = await renderDirectory(sort, { loading: sort === 'random' });
    expect(screen.getByText('分支选择测试内容')).not.toBeVisible();
    mockCounts({ ready: 12 });
    view.rerender(directory(sort));
    await flushPendingUpdates();
    expect(screen.getByText('分支选择测试内容')).toBeVisible();
  });

  it('keeps a visible retry when part of the download ranking is unknown', async () => {
    mockSeed(0x0bad_c0de);
    const retry = vi.fn();
    mockCounts({ ready: 0, failed: true }, retry);
    render(<ConsumerPackageDirectory
      items={[...items, { ...items[0], packageId: 'dlc:daoyuan.unknown_count' }]}
      sort="downloads" onSortChange={() => undefined}
      title="Directory content" titleId="directory-title"
    />);

    expect(screen.getByRole('alert')).toBeVisible();
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: "Retry download counts" }));
    expect(retry).toHaveBeenCalledOnce();
    expect(screen.queryByText("Arranging directory content")).not.toBeInTheDocument();
  });

  it('reveals the random collection it has when the walk fails', async () => {
    mockSeed(0x0bad_c0de);
    mockCounts({ ready: 12 });
    await renderDirectory('random', { failed: true });

    // Failure can reveal the available random subset while retaining the retry action below.
    expect(screen.queryByText("Arranging directory content")).not.toBeInTheDocument();
    expect(screen.getByText('分支选择测试内容')).toBeVisible();
  });

  it('reveals the latest order as soon as the seed is ready, collection or not', async () => {
    mockSeed(0x0bad_c0de);
    mockCounts({ ready: 12 });
    await renderDirectory('latest', { loading: true });

    // Registry ordering only appends, so the initial page need not wait for the complete collection.
    expect(screen.queryByText("Arranging directory content")).not.toBeInTheDocument();
    expect(screen.getByText('分支选择测试内容')).toBeVisible();
  });
});
