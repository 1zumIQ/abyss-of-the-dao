import { webcrypto } from 'node:crypto';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useCatalogSearch } from './use-catalog-search';
import { generatedCatalogSearchAssets } from '@daoyuan/catalog-data/testing/search-assets';

const providerMocks = vi.hoisted(() => ({
  get: vi.fn(),
  preload: vi.fn(),
  reset: vi.fn(),
  search: vi.fn(),
}));

vi.mock('./search-provider', () => ({
  getWikiCatalogSearchProvider: providerMocks.get,
  resetWikiCatalogSearchProvider: providerMocks.reset,
}));

const identity = {
  sourceVersion: 'v53',
  generatedAt: '2026-08-01T00:00:00.000Z',
  scope: 'lore',
} as const;
const expectedKeys = ['lore:1', 'lore:2'] as const;

function successfulSearch(key: string) {
  return {
    status: 'success' as const,
    provider: 'substring' as const,
    hits: [{
      key,
      matchTier: 1 as const,
      score: 0,
      provider: 'substring' as const,
    }],
  };
}

describe('useCatalogSearch', () => {
  beforeEach(() => {
    providerMocks.preload.mockReset();
    providerMocks.reset.mockReset();
    providerMocks.search.mockReset().mockResolvedValue({
      status: 'success',
      provider: 'orama',
      hits: [],
    });
    providerMocks.get.mockReset().mockReturnValue({
      preload: providerMocks.preload,
      search: providerMocks.search,
    });
  });

  it('defers provider construction until search intent and reuses it for the query', async () => {
    const { result, rerender } = renderHook(
      ({ enabled, query }) => useCatalogSearch({
        identity,
        expectedKeys,
        enabled,
        query,
      }),
      { initialProps: { enabled: false, query: '' } },
    );

    expect(result.current.state).toEqual({ status: 'idle' });
    expect(providerMocks.get).not.toHaveBeenCalled();

    act(() => result.current.preload());
    await waitFor(() => expect(providerMocks.preload).toHaveBeenCalledOnce());

    rerender({ enabled: true, query: '林若悠' });
    await waitFor(() => expect(result.current.state).toEqual({
      status: 'ready',
      provider: 'orama',
      isUpdating: false,
      hits: [],
    }));

    expect(providerMocks.get).toHaveBeenCalledOnce();
    expect(providerMocks.search).toHaveBeenCalledWith(
      '林若悠',
      expect.any(AbortSignal),
      { includeContent: true },
    );
  });

  it('does not retain full-text hits while switching to keyword mode', async () => {
    let finishKeywordSearch!: (value: ReturnType<typeof successfulSearch>) => void;
    providerMocks.search.mockResolvedValueOnce(successfulSearch('lore:1'));
    const { result, rerender } = renderHook(({ includeContent }) => useCatalogSearch({
      identity, expectedKeys, query: '正文', enabled: true, includeContent,
    }), { initialProps: { includeContent: true } });
    await waitFor(() => expect(result.current.state).toMatchObject({ status: 'ready' }));
    providerMocks.search.mockImplementation(() => new Promise((resolve) => { finishKeywordSearch = resolve; }));
    rerender({ includeContent: false });
    expect(result.current.state).toEqual({ status: 'loading' });
    await waitFor(() => expect(finishKeywordSearch).toBeTypeOf('function'));
    await act(async () => { finishKeywordSearch(successfulSearch('lore:2')); });
    await waitFor(() => expect(result.current.state).toMatchObject({
      status: 'ready', hits: [expect.objectContaining({ key: 'lore:2' })],
    }));
  });

  it('keeps the last ready result visible while the next query is pending', async () => {
    let resolveFirst: ((value: ReturnType<typeof successfulSearch>) => void) | undefined;
    let resolveSecond: ((value: ReturnType<typeof successfulSearch>) => void) | undefined;
    providerMocks.search
      .mockImplementationOnce(() => new Promise((resolve) => {
        resolveFirst = resolve;
      }))
      .mockImplementationOnce(() => new Promise((resolve) => {
        resolveSecond = resolve;
      }));

    const { result, rerender } = renderHook(
      ({ query }) => useCatalogSearch({
        identity,
        expectedKeys,
        query,
        enabled: true,
      }),
      { initialProps: { query: '境界' } },
    );

    expect(result.current.state).toEqual({ status: 'loading' });
    await waitFor(() => expect(providerMocks.search).toHaveBeenCalledOnce());

    await act(async () => {
      resolveFirst?.(successfulSearch('lore:1'));
    });
    await waitFor(() => expect(result.current.state).toMatchObject({
      status: 'ready',
      isUpdating: false,
      hits: [expect.objectContaining({ key: 'lore:1' })],
    }));

    rerender({ query: '宗门' });

    expect(result.current.state).toMatchObject({
      status: 'ready',
      isUpdating: true,
      hits: [expect.objectContaining({ key: 'lore:1' })],
    });
    await waitFor(() => expect(providerMocks.search).toHaveBeenCalledTimes(2));

    await act(async () => {
      resolveSecond?.(successfulSearch('lore:2'));
    });
    await waitFor(() => expect(result.current.state).toMatchObject({
      status: 'ready',
      isUpdating: false,
      hits: [expect.objectContaining({ key: 'lore:2' })],
    }));
  });

  it('replaces a sticky failed provider only after an explicit retry', async () => {
    const realProvider = await vi.importActual<typeof import('./search-provider')>('./search-provider');
    const { loadLoreIndex } = await import('@daoyuan/data/server');
    const { getCatalogSearchResourceResponse } = await import('@daoyuan/catalog-data/server/search');
    const index = await loadLoreIndex('v53');
    const realIdentity = { sourceVersion: 'v53', generatedAt: index.generatedAt, scope: 'lore' } as const;
    const keys = index.entries.map(({ id }) => `lore:${id}`);
    vi.stubGlobal('crypto', webcrypto);
    const fetchMock = vi.fn(async (_input: RequestInfo | URL) => new Response(null, { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);
    providerMocks.get.mockImplementation(realProvider.getWikiCatalogSearchProvider);
    providerMocks.reset.mockImplementation(realProvider.resetWikiCatalogSearchProvider);
    const { result, unmount } = renderHook(() => useCatalogSearch({ identity: realIdentity, expectedKeys: keys, query: '境界', enabled: true }));
    try {
      await waitFor(() => expect(result.current.state).toMatchObject({ status: 'error', recoverable: true }));
      fetchMock.mockImplementation(async (input) => {
        const parts = new URL(String(input), 'https://wiki.test').pathname.split('/');
        return getCatalogSearchResourceResponse(generatedCatalogSearchAssets, parts.at(-3), parts.at(-1));
      });
      expect(result.current.state.status).toBe('error');
      act(() => result.current.retry());
      await waitFor(() => expect(result.current.state).toMatchObject({ status: 'ready', provider: 'orama' }));
    } finally {
      unmount();
      realProvider.resetWikiCatalogSearchProvider(realIdentity);
      vi.unstubAllGlobals();
    }
  });

  it.each([false, true])('ignores a late result after enabled=%s replaces the pending query', async (enabled) => {
    let finishOldSearch!: (value: ReturnType<typeof successfulSearch>) => void;
    let oldSignal!: AbortSignal;
    providerMocks.search
      .mockImplementationOnce((_query: string, signal: AbortSignal) => {
        oldSignal = signal;
        return new Promise((resolve) => { finishOldSearch = resolve; });
      })
      .mockResolvedValue(successfulSearch('lore:2'));
    const { result, rerender } = renderHook((props) => useCatalogSearch({ identity, expectedKeys, ...props }), {
      initialProps: { query: '旧查询', enabled: true },
    });
    await waitFor(() => expect(finishOldSearch).toBeTypeOf('function'));
    rerender({ query: '新查询', enabled });
    if (enabled) await waitFor(() => expect(result.current.state.status).toBe('ready'));
    await act(async () => finishOldSearch(successfulSearch('lore:1')));
    expect(oldSignal.aborted).toBe(true);
    if (enabled) {
      expect(result.current.state).toMatchObject({ status: 'ready', hits: [expect.objectContaining({ key: 'lore:2' })] });
    } else {
      expect(result.current.state).toEqual({ status: 'idle' });
      rerender({ query: '新查询', enabled: true });
      await waitFor(() => expect(result.current.state).toMatchObject({ status: 'ready', hits: [expect.objectContaining({ key: 'lore:2' })] }));
    }
  });

});
