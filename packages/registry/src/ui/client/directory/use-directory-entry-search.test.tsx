/** @vitest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { releaseBrowseCodec, type ReleaseBrowseIdentity } from '@daoyuan/registry/domain/release-browse';
import type { PublicPackageListItemV1 } from '@daoyuan/registry/domain/contracts';
import {
  WorkshopConsumerRegistryContext,
  type WorkshopConsumerRegistryContextValue,
} from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';
import { useDirectoryEntrySearch } from './use-directory-entry-search';

/** Script which packages include the keyword on their search page. */
const readSearchPage = vi.fn<(packageId: string) => Promise<boolean>>();
let registry: WorkshopConsumerRegistryContextValue;

function Providers({ children }: Readonly<{ children: ReactNode }>) {
  return <WorkshopConsumerRegistryContext.Provider value={registry}>{children}</WorkshopConsumerRegistryContext.Provider>;
}

function renderSearch(text: string | null, detailed = true) {
  return renderHook(
    (props: { text: string | null; detailed: boolean }) => useDirectoryEntrySearch(items, props.text, props.detailed),
    { initialProps: { text, detailed }, wrapper: Providers },
  );
}

const items: PublicPackageListItemV1[] = Array.from({ length: 10 }, (_, index) => ({
  packageId: `dlc:daoyuan.item${index}`, type: 'dlc', publisher: null, thumbnail: null,
  latestRelease: { version: '1.0.0', displayName: index === 9 ? 'needle metadata' : `Item ${index}`,
    summary: '', tags: [], publishedAt: '2026-09-01T00:00:00.000Z' },
}));
const idsOf = (list: readonly PublicPackageListItemV1[]) => list.map((item) => item.packageId);
const idAt = (index: number) => items[index].packageId;

beforeEach(() => {
  readSearchPage.mockReset();
  function releaseIdentity(packageId: string, version: string): ReleaseBrowseIdentity {
    return { packageId, version, availability: 'available', documentSha256: packageId.slice(-1).repeat(64) };
  }
  vi.stubGlobal('fetch', async (path: string) => {
    const url = new URL(path, 'https://site.example');
    const packageId = decodeURIComponent(url.pathname.split('/').at(-4)!);
    const matched = await readSearchPage(packageId);
    return Response.json(releaseBrowseCodec.encode({
      ...releaseIdentity(packageId, '1.0.0'),
      view: { kind: 'search', projection: { texts: matched ? ['needle'] : [], offset: 0, nextOffset: null } },
    }));
  });
  registry = {
    status: 'ready',
    failureReason: null,
    registrySnapshotSource: 'current',
    consumerRegistry: { query: vi.fn(), collection: vi.fn(), packageCover: vi.fn(), packageName: vi.fn(), releaseIdentity },
    retry: vi.fn(),
    copyPinnedBytesForPreview: vi.fn(),
  };
});

afterEach(() => { vi.unstubAllGlobals(); });

describe('directory entry search', () => {
  it('matches metadata only in brief mode', () => {
    const view = renderSearch('needle', false);

    expect(idsOf(view.result.current.items)).toEqual([idAt(9)]);
    expect(view.result.current.loading).toBe(false);
    expect(view.result.current.total).toBe(0);
  });

  it('ignores an older detailed search that completes after returning to brief mode', async () => {
    const completions: ((matches: boolean) => void)[] = [];
    readSearchPage.mockImplementation(() => new Promise<boolean>((resolve) => { completions.push(resolve); }));
    const view = renderSearch('needle', false);
    view.rerender({ text: 'needle', detailed: true });
    await waitFor(() => expect(completions.length).toBeGreaterThan(0));

    view.rerender({ text: 'needle', detailed: false });
    await act(async () => { completions.forEach((complete) => complete(true)); });

    expect(idsOf(view.result.current.items)).toEqual([idAt(9)]);
    expect(view.result.current.loading).toBe(false);
    expect(view.result.current.failed).toBe(0);
  });

  /** Entry reads that stay pending until the case settles each one by package ID. */
  function pendingReads() {
    const pending = new Map<string, { resolve: (matched: boolean) => void; reject: (error: Error) => void }>();
    readSearchPage.mockImplementation((id) => new Promise<boolean>((resolve, reject) => {
      pending.set(id, { resolve, reject });
    }));
    return pending;
  }

  it('keeps the same visible results while only progress or failures change', async () => {
    const pending = pendingReads();
    const view = renderSearch('needle');
    const initialResults = view.result.current.items;
    expect(initialResults).toEqual([items[9]]);

    await waitFor(() => expect(pending.has(idAt(1))).toBe(true));
    await act(async () => { pending.get(idAt(0))!.resolve(false); });
    await act(async () => { pending.get(idAt(1))!.reject(new Error('Unavailable')); });

    expect(view.result.current.checked).toBe(2);
    expect(view.result.current.failed).toBe(1);
    expect(view.result.current.items).toBe(initialResults);
    view.unmount();
  });

  it('adds an entry match in directory order without changing the previous results', async () => {
    const pending = pendingReads();
    const view = renderSearch('needle');
    const initialResults = view.result.current.items;

    await waitFor(() => expect(pending.has(idAt(2))).toBe(true));
    await act(async () => { pending.get(idAt(2))!.resolve(true); });

    expect(view.result.current.items).toEqual([items[2], items[9]]);
    expect(initialResults).toEqual([items[9]]);
    view.unmount();
  });

  /** Entry reads that fail for the given indexes and match items 0, 1 and 5. */
  function failingReads(indexes: readonly number[]) {
    const failing = new Set(indexes.map(idAt));
    readSearchPage.mockImplementation(async (id) => {
      if (failing.has(id)) throw new Error('Unavailable');
      return [idAt(0), idAt(1), idAt(5)].includes(id);
    });
    return failing;
  }

  it('searches the entire scope automatically and counts the failures', async () => {
    failingReads([1, 2, 3, 4, 6]);
    const view = renderSearch('needle');

    await waitFor(() => expect(view.result.current.loading).toBe(false));
    expect(view.result.current.checked).toBe(9);
    expect(view.result.current.failed).toBe(5);
    expect(view.result.current.failure).toMatchObject({ operation: 'read_release_content', packageId: idAt(1) });
    expect(idsOf(view.result.current.items)).toEqual([idAt(0), idAt(5), idAt(9)]);
  });

  it('retries only the failures and keeps earlier matches while retrying', async () => {
    const failing = failingReads([1, 2, 3, 4, 6]);
    const view = renderSearch('needle');
    await waitFor(() => expect(view.result.current.loading).toBe(false));
    const previousMatches = view.result.current.items;
    failing.clear();
    failing.add(idAt(1));

    act(() => view.result.current.retry());

    expect(view.result.current.items).toBe(previousMatches);
    await waitFor(() => expect(view.result.current.loading).toBe(false));
    expect(view.result.current.failed).toBe(1);
    expect(view.result.current.checked).toBe(9);
    expect(view.result.current.items).toBe(previousMatches);
  });

  it('adds matches that a successful retry recovers', async () => {
    const failing = failingReads([1, 2, 3, 4, 6]);
    const view = renderSearch('needle');
    await waitFor(() => expect(view.result.current.loading).toBe(false));
    failing.clear();

    act(() => view.result.current.retry());

    await waitFor(() => expect(view.result.current.failed).toBe(0));
    expect(view.result.current.loading).toBe(false);
    expect(idsOf(view.result.current.items)).toEqual([idAt(0), idAt(1), idAt(5), idAt(9)]);
  });

  /** Entry reads that track how many run at once and finish when the case releases them. */
  function boundedReads() {
    const reads = { active: 0, maximum: 0, pending: new Map<string, () => void>() };
    readSearchPage.mockImplementation((id) => {
      reads.active++;
      reads.maximum = Math.max(reads.maximum, reads.active);
      return new Promise<boolean>((resolve) => reads.pending.set(id, () => {
        reads.active--;
        reads.pending.delete(id);
        resolve(true);
      }));
    });
    return reads;
  }

  it('refills a free read slot as soon as any read finishes and keeps result order', async () => {
    const reads = boundedReads();
    const view = renderSearch('needle');
    await waitFor(() => expect(reads.pending.size).toBe(4));

    // Keep the first request slow: completing another must immediately refill its slot.
    await act(async () => { reads.pending.get(idAt(2))!(); });

    await waitFor(() => expect(reads.pending.has(idAt(4))).toBe(true));
    expect(view.result.current.checked).toBe(1);
    expect(idsOf(view.result.current.items)).toEqual([idAt(2), idAt(9)]);
  });

  it('never runs more than four entry reads at once while searching every candidate', async () => {
    const reads = boundedReads();
    const view = renderSearch('needle');
    await waitFor(() => expect(reads.pending.size).toBe(4));

    while (view.result.current.loading) {
      await act(async () => { [...reads.pending.values()].forEach((complete) => complete()); });
    }

    expect(reads.maximum).toBe(4);
    expect(view.result.current.checked).toBe(9);
    expect(view.result.current.items).toEqual(items);
  });

  it('shares in-flight texts across a new query and aborts them on exit', async () => {
    const pending = new Map<string, AbortSignal>();
    const read = vi.fn((path: string, init: RequestInit) => new Promise<Response>((_, reject) => {
      const signal = init.signal!;
      pending.set(path, signal);
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    }));
    vi.stubGlobal('fetch', read);
    const view = renderSearch('needle');
    await waitFor(() => expect(pending.size).toBe(4));
    view.rerender({ text: 'other', detailed: true });
    view.unmount();
    await waitFor(() => expect([...pending.values()].every((signal) => signal.aborted)).toBe(true));
    expect(read).toHaveBeenCalledTimes(4);
  });

  it('keeps the visible matches and stops new searches when the pinned Index expires', async () => {
    readSearchPage.mockResolvedValue(true);
    const view = renderSearch('needle');
    await waitFor(() => expect(view.result.current.items).toEqual(items));
    registry = { ...registry, status: 'expired' };
    view.rerender({ text: 'needle', detailed: true });
    expect(view.result.current.items).toEqual(items);

    readSearchPage.mockClear();
    view.rerender({ text: 'other', detailed: true });
    expect(readSearchPage).not.toHaveBeenCalled();
    expect(view.result.current.loading).toBe(false);
  });

  it('counts the works an expired Index left unsearched and offers no retry', () => {
    registry = { ...registry, status: 'expired' };
    const view = renderSearch('needle');

    expect(view.result.current).toMatchObject({ loading: false, failed: 9, canRetry: false });
    expect(idsOf(view.result.current.items)).toEqual([idAt(9)]);
  });

  it('keeps the failures of a finished search after the Index expires', async () => {
    failingReads([1, 2]);
    const view = renderSearch('needle');
    await waitFor(() => expect(view.result.current.loading).toBe(false));

    registry = { ...registry, status: 'expired' };
    view.rerender({ text: 'needle', detailed: true });

    expect(view.result.current).toMatchObject({ checked: 9, failed: 2, canRetry: false });
  });

  it('ignores late matches from a superseded search', async () => {
    const pending: ((value: boolean) => void)[] = [];
    readSearchPage.mockImplementation(() => new Promise<boolean>((resolve) => { pending.push(resolve); }));
    const view = renderSearch('needle');
    await waitFor(() => expect(pending).toHaveLength(4));

    view.rerender({ text: null, detailed: true });
    await act(async () => { pending.forEach((resolve) => resolve(true)); });

    expect(view.result.current.items).toEqual(items);
    expect(view.result.current.checked).toBe(0);
    expect(view.result.current.loading).toBe(false);
  });
});

describe('repeated search scopes', () => {
  /** A settled search for "needle" whose single failure was retried successfully. */
  async function settledRetriedSearch() {
    let unavailable = true;
    readSearchPage.mockImplementation(async (id) => {
      if (unavailable && id === idAt(2)) throw new Error('Unavailable');
      return id === idAt(0);
    });
    const view = renderSearch('needle');
    await waitFor(() => expect(view.result.current.failed).toBe(1));
    unavailable = false;
    act(() => view.result.current.retry());
    await waitFor(() => expect(view.result.current.failed).toBe(0));
    expect(view.result.current.loading).toBe(false);
    return view;
  }

  it('keeps the settled search for the same trimmed query', async () => {
    const view = await settledRetriedSearch();

    view.rerender({ text: ' needle ', detailed: true });

    expect(view.result.current.loading).toBe(false);
    expect(view.result.current.checked).toBe(9);
    expect(idsOf(view.result.current.items)).toEqual([idAt(0), idAt(9)]);
  });

  it('does not evict the start of a release while scanning beyond the text budget', async () => {
    const first = items.slice(0, 1);
    const identity = registry.consumerRegistry.releaseIdentity(first[0].packageId, first[0].latestRelease.version)!;
    const reads: number[] = [];
    vi.stubGlobal('fetch', async (path: string) => {
      const offset = Number(new URL(path, 'https://site.example').searchParams.get('offset'));
      reads.push(offset);
      const texts = Array.from({ length: 1000 }, (_, index) => `page ${offset / 1000} term ${index}`.padEnd(960, 'x'));
      const nextOffset = offset === 4000 ? null : offset + texts.length;
      return Response.json(releaseBrowseCodec.encode({
        ...identity, view: { kind: 'search', projection: { texts, offset, nextOffset } },
      }));
    });
    const view = renderHook((query: string) => useDirectoryEntrySearch(first, query), {
      initialProps: 'page 4', wrapper: Providers,
    });
    await waitFor(() => expect(view.result.current.items).toEqual(first));
    expect(reads).toEqual([0, 1000, 2000, 3000, 4000]);
    view.rerender('page 0');
    await waitFor(() => expect(view.result.current.items).toEqual(first));
    expect(reads).toHaveLength(5);
  });

  it('keeps a stable part of a scope larger than the text budget for the next query', async () => {
    const reads: string[] = [];
    vi.stubGlobal('fetch', async (path: string) => {
      const packageId = decodeURIComponent(new URL(path, 'https://site.example').pathname.split('/').at(-4)!);
      reads.push(packageId);
      // Under 2 MiB of UTF-16 each: four of the eight releases fit.
      const texts = Array.from({ length: 1_000 }, () => 'x'.repeat(960));
      return Response.json(releaseBrowseCodec.encode({
        ...registry.consumerRegistry.releaseIdentity(packageId, '1.0.0')!,
        view: { kind: 'search', projection: { texts, offset: 0, nextOffset: null } },
      }));
    });
    const scope = items.slice(0, 8);
    const view = renderHook((query: string) => useDirectoryEntrySearch(scope, query), {
      initialProps: 'first', wrapper: Providers,
    });
    await waitFor(() => expect(view.result.current.checked).toBe(8));
    expect(new Set(reads)).toEqual(new Set(idsOf(scope)));

    for (const query of ['second', 'third']) {
      reads.length = 0;
      view.rerender(query);
      await waitFor(() => expect(view.result.current.checked).toBe(8));
      expect([...reads].sort()).toEqual(idsOf(scope.slice(4)));
    }
  });

  it('searches the whole scope again, not the old retry scope, after returning to a query', async () => {
    const view = await settledRetriedSearch();
    readSearchPage.mockClear();
    view.rerender({ text: 'other', detailed: true });
    await waitFor(() => expect(view.result.current.loading).toBe(false));

    view.rerender({ text: 'needle', detailed: true });

    await waitFor(() => expect(view.result.current.loading).toBe(false));
    // The first query matched item 9 by metadata. Only the second query needed its texts.
    expect(readSearchPage).toHaveBeenCalledExactlyOnceWith(idAt(9));
    expect(view.result.current.checked).toBe(9);
    expect(idsOf(view.result.current.items)).toEqual([idAt(0), idAt(9)]);
  });
});
