/** @vitest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicPackageListItemV1 } from '@/modules/registry/domain/contracts';
import { useDirectoryEntrySearch } from './use-directory-entry-search';

const matchesEntries = vi.hoisted(() => vi.fn());
const client = vi.hoisted(() => ({ matchesEntries }));
vi.mock('@/modules/registry/ui/client/session/WorkshopConsumerRegistryContext', () => ({
  useWorkshopConsumerRegistry: () => ({ releaseContent: client }),
}));
const items: PublicPackageListItemV1[] = Array.from({ length: 10 }, (_, index) => ({
  packageId: `dlc:daoyuan.item${index}`, type: 'dlc', publisher: null, thumbnail: null,
  latestRelease: { version: '1.0.0', displayName: index === 9 ? 'needle metadata' : `Item ${index}`,
    summary: '', tags: [], publishedAt: '2026-09-01T00:00:00.000Z' },
}));

describe('directory entry search', () => {
  it('uses metadata only in brief mode and ignores an older detailed search completion', async () => {
    const completions: ((matches: boolean) => void)[] = [];
    matchesEntries.mockImplementation(() => new Promise<boolean>((resolve) => { completions.push(resolve); }));
    const view = renderHook(({ detailed }) => useDirectoryEntrySearch(items, 'needle', detailed), {
      initialProps: { detailed: false },
    });
    expect(view.result.current.items.map((item) => item.packageId)).toEqual([items[9].packageId]);
    expect(view.result.current.loading).toBe(false);
    expect(matchesEntries).not.toHaveBeenCalled();
    view.rerender({ detailed: true });
    await waitFor(() => expect(matchesEntries).toHaveBeenCalled());
    view.rerender({ detailed: false });
    await act(async () => { completions.forEach((complete) => complete(true)); });
    expect(view.result.current.items.map((item) => item.packageId)).toEqual([items[9].packageId]);
    expect(view.result.current.loading).toBe(false);
    expect(view.result.current.failed).toBe(0);
  });

  beforeEach(() => { matchesEntries.mockReset(); });

  it('retains visible results while only progress or failures change', async () => {
    const pending = new Map<string, {
      resolve: (matched: boolean) => void;
      reject: (error: Error) => void;
    }>();
    matchesEntries.mockImplementation((id: string) => new Promise<boolean>((resolve, reject) => {
      pending.set(id, { resolve, reject });
    }));
    const view = renderHook(() => useDirectoryEntrySearch(items, 'needle'));
    const initialResults = view.result.current.items;
    expect(initialResults).toEqual([items[9]]);

    await act(async () => { pending.get(items[0].packageId)!.resolve(false); });
    expect(view.result.current.checked).toBe(1);
    expect(view.result.current.items).toBe(initialResults);

    await act(async () => { pending.get(items[1].packageId)!.reject(new Error('Unavailable')); });
    expect(view.result.current.checked).toBe(2);
    expect(view.result.current.failed).toBe(1);
    expect(view.result.current.items).toBe(initialResults);

    await act(async () => { pending.get(items[2].packageId)!.resolve(true); });
    expect(view.result.current.items).toEqual([items[2], items[9]]);
    expect(initialResults).toEqual([items[9]]);
    view.unmount();
  });

  it('automatically searches the entire scope and retries all failures once without dropping matches', async () => {
    const failing = new Set([1, 2, 3, 4, 6].map(index => items[index].packageId));
    matchesEntries.mockImplementation(async (id: string) => {
      if (failing.has(id)) throw new Error('Unavailable');
      return [items[0].packageId, items[1].packageId, items[5].packageId].includes(id);
    });
    const view = renderHook(() => useDirectoryEntrySearch(items, 'needle'));
    expect(view.result.current.items.map(item => item.packageId)).toEqual([items[9].packageId]);
    await waitFor(() => expect(view.result.current.loading).toBe(false));
    expect(view.result.current.checked).toBe(9);
    expect(view.result.current.remaining).toBe(0);
    expect(view.result.current.failed).toBe(5);
    const previousMatches = view.result.current.items;

    failing.clear();
    failing.add(items[1].packageId);
    act(() => view.result.current.retry());
    expect(view.result.current.items).toBe(previousMatches);
    await waitFor(() => expect(view.result.current.loading).toBe(false));
    expect(view.result.current.failed).toBe(1);
    expect(view.result.current.checked).toBe(9);
    expect(view.result.current.items).toBe(previousMatches);

    failing.clear();
    act(() => view.result.current.retry());
    await waitFor(() => expect(view.result.current.failed).toBe(0));
    expect(view.result.current.loading).toBe(false);
    expect(view.result.current.items.map(item => item.packageId)).toEqual([
      items[0].packageId, items[1].packageId, items[5].packageId, items[9].packageId,
    ]);
  });

  it('refills a bounded pool as each read finishes and preserves result order', async () => {
    let active = 0;
    let maximum = 0;
    const pending = new Map<string, () => void>();
    matchesEntries.mockImplementation((id: string) => {
      active++;
      maximum = Math.max(maximum, active);
      return new Promise<boolean>(resolve => pending.set(id, () => { active--; pending.delete(id); resolve(true); }));
    });
    const view = renderHook(() => useDirectoryEntrySearch(items, 'needle'));
    await waitFor(() => expect(pending.size).toBe(4));
    // Keep the first request slow: completing another must immediately refill its slot.
    await act(async () => { pending.get(items[2].packageId)!(); });
    await waitFor(() => expect(pending.has(items[4].packageId)).toBe(true));
    expect(view.result.current.checked).toBe(1);
    expect(view.result.current.items.map(item => item.packageId)).toEqual([items[2].packageId, items[9].packageId]);
    while (view.result.current.loading) {
      await act(async () => { [...pending.values()].forEach(complete => complete()); });
    }
    expect(maximum).toBe(4);
    expect(view.result.current.checked).toBe(9);
    expect(view.result.current.items).toEqual(items);
    expect(matchesEntries).toHaveBeenCalledTimes(9);
  });

  it('aborts superseded searches and ignores late matches', async () => {
    const pending: { signal: AbortSignal; resolve: (value: boolean) => void }[] = [];
    matchesEntries.mockImplementation((_id, _version, _query, signal) => new Promise<boolean>((resolve) => pending.push({ signal, resolve })));
    const view = renderHook(({ text }) => useDirectoryEntrySearch(items, text), { initialProps: { text: 'needle' as string | null } });
    await waitFor(() => expect(pending).toHaveLength(4));
    view.rerender({ text: null });
    expect(pending.every(({ signal }) => signal.aborted)).toBe(true);
    await act(async () => { pending.forEach(({ resolve }) => resolve(true)); });
    expect(view.result.current.items).toEqual(items);
    expect(view.result.current.checked).toBe(0);
    expect(view.result.current.loading).toBe(false);
  });
});

describe('repeated search scopes', () => {
  it('does not refetch the same trimmed query or reuse an old retry scope after returning to it', async () => {
    let unavailable = true;
    matchesEntries.mockImplementation(async (id: string) => {
      if (unavailable && id === items[2].packageId) throw new Error('Unavailable');
      return id === items[0].packageId;
    });
    const view = renderHook(({ text }) => useDirectoryEntrySearch(items, text), { initialProps: { text: 'needle' } });
    await waitFor(() => expect(view.result.current.loading).toBe(false));
    expect(view.result.current.failed).toBe(1);
    unavailable = false;
    act(() => view.result.current.retry());
    await waitFor(() => expect(view.result.current.loading).toBe(false));
    expect(view.result.current.failed).toBe(0);
    const settledCalls = matchesEntries.mock.calls.length;
    view.rerender({ text: ' needle ' });
    expect(matchesEntries).toHaveBeenCalledTimes(settledCalls);
    view.rerender({ text: 'other' });
    await waitFor(() => expect(view.result.current.loading).toBe(false));
    const beforeReturn = matchesEntries.mock.calls.length;
    view.rerender({ text: 'needle' });
    await waitFor(() => expect(view.result.current.loading).toBe(false));
    expect(matchesEntries.mock.calls.length - beforeReturn).toBe(9);
    expect(view.result.current.checked).toBe(9);
    expect(view.result.current.items.map(item => item.packageId)).toEqual([items[0].packageId, items[9].packageId]);
  });
});
