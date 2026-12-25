/** @vitest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicPackageListItemV1 } from '@daoyuan/registry/domain/contracts';
import {
  WorkshopConsumerRegistryContext,
  type WorkshopConsumerRegistryContextValue,
} from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';
import { useDirectoryEntrySearch } from './use-directory-entry-search';

/** Release-content entry reads are the network boundary; each case scripts them. */
const matchesEntries = vi.fn<WorkshopConsumerRegistryContextValue['releaseContent']['matchesEntries']>();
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
  matchesEntries.mockReset();
  registry = {
    status: 'ready',
    failureReason: null,
    registrySnapshotSource: 'current',
    consumerRegistry: { query: vi.fn(), collection: vi.fn(), packageCover: vi.fn() },
    releaseContent: { matchesEntries, open: vi.fn(), query: vi.fn() },
    retry: vi.fn(),
    copyPinnedBytesForPreview: vi.fn(),
    cardManifest: vi.fn(),
  };
});

describe('directory entry search', () => {
  it('matches metadata only in brief mode', () => {
    const view = renderSearch('needle', false);

    expect(idsOf(view.result.current.items)).toEqual([idAt(9)]);
    expect(view.result.current.loading).toBe(false);
    expect(view.result.current.total).toBe(0);
  });

  it('ignores an older detailed search that completes after returning to brief mode', async () => {
    const completions: ((matches: boolean) => void)[] = [];
    matchesEntries.mockImplementation(() => new Promise<boolean>((resolve) => { completions.push(resolve); }));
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
    matchesEntries.mockImplementation((id) => new Promise<boolean>((resolve, reject) => {
      pending.set(id, { resolve, reject });
    }));
    return pending;
  }

  it('keeps the same visible results while only progress or failures change', async () => {
    const pending = pendingReads();
    const view = renderSearch('needle');
    const initialResults = view.result.current.items;
    expect(initialResults).toEqual([items[9]]);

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

    await act(async () => { pending.get(idAt(2))!.resolve(true); });

    expect(view.result.current.items).toEqual([items[2], items[9]]);
    expect(initialResults).toEqual([items[9]]);
    view.unmount();
  });

  /** Entry reads that fail for the given indexes and match items 0, 1 and 5. */
  function failingReads(indexes: readonly number[]) {
    const failing = new Set(indexes.map(idAt));
    matchesEntries.mockImplementation(async (id) => {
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
    expect(view.result.current.remaining).toBe(0);
    expect(view.result.current.failed).toBe(5);
    expect(view.result.current.failure).toMatchObject({ operation: 'load_release_document', packageId: idAt(1) });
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
    matchesEntries.mockImplementation((id) => {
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

  it('ignores late matches from a superseded search', async () => {
    const pending: ((value: boolean) => void)[] = [];
    matchesEntries.mockImplementation(() => new Promise<boolean>((resolve) => { pending.push(resolve); }));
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
    matchesEntries.mockImplementation(async (id) => {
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

  it('searches the whole scope again, not the old retry scope, after returning to a query', async () => {
    const view = await settledRetriedSearch();
    view.rerender({ text: 'other', detailed: true });
    await waitFor(() => expect(view.result.current.loading).toBe(false));

    view.rerender({ text: 'needle', detailed: true });

    expect(view.result.current.checked).toBe(0);
    await waitFor(() => expect(view.result.current.loading).toBe(false));
    expect(view.result.current.checked).toBe(9);
    expect(idsOf(view.result.current.items)).toEqual([idAt(0), idAt(9)]);
  });
});
