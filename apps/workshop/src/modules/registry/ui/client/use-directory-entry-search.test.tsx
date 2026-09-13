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

  it('bounds reads, isolates failures, and retries without dropping matches or progress', async () => {
    let fail = true;
    matchesEntries.mockImplementation(async (id: string) => {
      if (id === items[1].packageId && fail) throw new Error('Unavailable');
      return id === items[0].packageId || id === items[5].packageId || id === items[1].packageId;
    });
    const view = renderHook(() => useDirectoryEntrySearch(items, 'needle'));
    expect(view.result.current.items.map((item) => item.packageId)).toEqual([items[9].packageId]);
    await waitFor(() => expect(view.result.current.checked).toBe(4));
    expect(matchesEntries).toHaveBeenCalledTimes(4);
    expect(view.result.current.failed).toBe(1);
    act(() => view.result.current.continueSearch());
    await waitFor(() => expect(view.result.current.checked).toBe(8));
    const previousMatches = view.result.current.items.map((item) => item.packageId);
    fail = false;
    act(() => view.result.current.retry());
    expect(view.result.current.items.map((item) => item.packageId)).toEqual(previousMatches);
    await waitFor(() => expect(view.result.current.failed).toBe(0));
    expect(view.result.current.checked).toBe(8);
    expect(view.result.current.remaining).toBe(1);
    expect(view.result.current.items.map((item) => item.packageId)).toEqual([
      items[0].packageId, items[1].packageId, items[5].packageId, items[9].packageId,
    ]);
  });

  it('aborts superseded searches and ignores late matches', async () => {
    const pending: { signal: AbortSignal; resolve: (value: boolean) => void }[] = [];
    matchesEntries.mockImplementation((_id, _version, _query, signal) => new Promise<boolean>((resolve) => pending.push({ signal, resolve })));
    const view = renderHook(({ text }) => useDirectoryEntrySearch(items, text), { initialProps: { text: 'needle' as string | null } });
    await waitFor(() => expect(pending).toHaveLength(2));
    view.rerender({ text: null });
    expect(pending.every(({ signal }) => signal.aborted)).toBe(true);
    await act(async () => { pending.forEach(({ resolve }) => resolve(true)); });
    expect(view.result.current.items).toEqual(items);
    expect(view.result.current.checked).toBe(0);
    expect(view.result.current.loading).toBe(false);
  });
});
