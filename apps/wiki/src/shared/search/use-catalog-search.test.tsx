import { webcrypto } from 'node:crypto';
import { act, renderHook, waitFor, type RenderHookOptions } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { setWikiClientRemoteReporter, type WikiClientFailure } from '@daoyuan/wiki-observability/client';
import { WORKSHOP_SEARCH_SOURCE } from '@daoyuan/content/search/keys';
import { catalogSearchRevisions } from '@daoyuan/data/search-metadata';
import { CatalogSearchSessionProvider } from './CatalogSearchSessionProvider';
import { createRevisionSearchResourceLocator } from '@/shared/testing/revision-search-locator';
import type { CatalogSearchSession } from './search-session';
import { useCatalogSearch } from './use-catalog-search';
import { generatedCatalogSearchAssets } from '@daoyuan/data/testing/search-assets';

const providerMocks = vi.hoisted(() => ({
  get: vi.fn(),
  preload: vi.fn(),
  reset: vi.fn(),
  search: vi.fn(),
}));
const router = vi.hoisted(() => ({ refresh: vi.fn() }));
/** What the consented reporter would send. */
const sent = vi.fn(async (_failure: WikiClientFailure) => 'accepted' as const);
setWikiClientRemoteReporter(sent);

vi.mock('./search-provider', () => ({
  getWikiCatalogSearchProvider: providerMocks.get,
  resetWikiCatalogSearchProvider: providerMocks.reset,
}));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const identity = {
  sourceVersion: 'v53',
  scope: 'lore',
} as const;
const expectedKeys = ['lore:1', 'lore:2'] as const;
const compiledSession: CatalogSearchSession = {
  sourceVersion: 'v53',
  searchRevision: catalogSearchRevisions.v53,
  token: catalogSearchRevisions.v53.slice('sha256:'.length),
};
/** The session the page currently supplies; a refreshed page supplies a new object. */
let pageSession: CatalogSearchSession | null = compiledSession;

function SessionWrapper({ children }: { children: ReactNode }) {
  return pageSession === null
    ? children
    : <CatalogSearchSessionProvider session={pageSession}>{children}</CatalogSearchSessionProvider>;
}

function renderSearchHook<Result, Props>(
  callback: (props: Props) => Result,
  options?: RenderHookOptions<Props>,
) {
  return renderHook(callback, { wrapper: SessionWrapper, ...options });
}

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
    pageSession = compiledSession;
    router.refresh.mockReset();
    sent.mockClear();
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
    const { result, rerender } = renderSearchHook(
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
    const { result, rerender } = renderSearchHook(({ includeContent }) => useCatalogSearch({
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

    const { result, rerender } = renderSearchHook(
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

  it('loads the provider again for the next search after a failed preload', async () => {
    providerMocks.get
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockReturnValue({ preload: providerMocks.preload, search: providerMocks.search });
    const { result, rerender } = renderSearchHook(
      ({ enabled }) => useCatalogSearch({ identity, expectedKeys, enabled, query: '林若悠' }),
      { initialProps: { enabled: false } },
    );
    act(() => result.current.preload());
    await waitFor(() => expect(providerMocks.get).toHaveBeenCalledOnce());

    rerender({ enabled: true });

    await waitFor(() => expect(result.current.state).toMatchObject({ status: 'ready', provider: 'orama' }));
    expect(providerMocks.get).toHaveBeenCalledTimes(2);
  });

  it('shows a failed search, and reports the defect, when its outcome cannot be shown', async () => {
    const reportError = vi.fn();
    vi.stubGlobal('reportError', reportError);
    const defect = new TypeError('Malformed outcome');
    providerMocks.search.mockResolvedValue({ get status(): never { throw defect; } });
    try {
      const { result } = renderSearchHook(() => useCatalogSearch({ identity, expectedKeys, enabled: true, query: '林若悠' }));

      await waitFor(() => expect(result.current.state).toMatchObject({ status: 'error', reason: 'provider-failed' }));
      await waitFor(() => expect(reportError).toHaveBeenCalledWith(defect));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('replaces a sticky failed provider only after an explicit retry', async () => {
    const realProvider = await vi.importActual<typeof import('./search-provider')>('./search-provider');
    const { generatedCatalogSource } = await import('@daoyuan/data/testing/generated-catalog');
    const { getCatalogSearchResourceResponse } = await import('@/shared/search/search-http');
    const index = await generatedCatalogSource.loadLoreIndex('v53');
    const realIdentity = { sourceVersion: 'v53', scope: 'lore' } as const;
    const keys = index.entries.map(({ id }) => `lore:${id}`);
    vi.stubGlobal('crypto', webcrypto);
    const fetchMock = vi.fn(async (_input: RequestInfo | URL) => new Response(null, { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);
    providerMocks.get.mockImplementation(realProvider.getWikiCatalogSearchProvider);
    providerMocks.reset.mockImplementation(realProvider.resetWikiCatalogSearchProvider);
    const { result, unmount } = renderSearchHook(() => useCatalogSearch({ identity: realIdentity, expectedKeys: keys, query: '境界', enabled: true }));
    try {
      await waitFor(() => expect(result.current.state).toMatchObject({ status: 'error', recoverable: true }));
      fetchMock.mockImplementation(async (input) => {
        const parts = new URL(String(input), 'https://wiki.test').pathname.split('/');
        return getCatalogSearchResourceResponse(
          createRevisionSearchResourceLocator(generatedCatalogSearchAssets),
          parts.at(-3),
          parts.at(-1),
        );
      });
      act(() => result.current.retry());
      await waitFor(() => expect(result.current.state).toMatchObject({ status: 'ready', provider: 'orama' }));
    } finally {
      unmount();
      realProvider.resetWikiCatalogSearchProvider(realIdentity, compiledSession);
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
    const { result, rerender } = renderSearchHook((props) => useCatalogSearch({ identity, expectedKeys, ...props }), {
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

  it('searches the session the page supplies', async () => {
    pageSession = { sourceVersion: 'v53', searchRevision: `sha256:${'a'.repeat(64)}`, token: 'b'.repeat(64) };
    renderSearchHook(() => useCatalogSearch({ identity, expectedKeys, query: '境界', enabled: true }));
    await waitFor(() => expect(providerMocks.get).toHaveBeenCalledWith(
      identity,
      { searchRevision: `sha256:${'a'.repeat(64)}`, token: 'b'.repeat(64) },
      expectedKeys,
    ));
  });

  it('searches the Workshop\'s session by its source and no builtin version with it', async () => {
    const workshop = { sourceVersion: WORKSHOP_SEARCH_SOURCE, scope: 'characters' } as const;
    pageSession = { ...compiledSession, sourceVersion: workshop.sourceVersion };
    const workshopKeys = ['character:workshop:0198c0de-0000-7000-8000-000000000001'];
    renderSearchHook(() => useCatalogSearch({ identity: workshop, expectedKeys: workshopKeys, query: 'Lin', enabled: true }));
    await waitFor(() => expect(providerMocks.get).toHaveBeenCalledWith(
      workshop,
      { searchRevision: compiledSession.searchRevision, token: compiledSession.token },
      workshopKeys,
    ));

    providerMocks.get.mockClear();
    const { result } = renderSearchHook(() => useCatalogSearch({ identity, expectedKeys, query: '境界', enabled: true }));
    await waitFor(() => expect(result.current.state).toMatchObject({ status: 'error', reason: 'provider-failed' }));
    expect(providerMocks.get).not.toHaveBeenCalled();
  });

  it('reports a search without an answer once, however many queries meet it, and nothing for a replaced query', async () => {
    const error = new Error('The documents are unreadable');
    providerMocks.search.mockImplementationOnce((_query: string, signal: AbortSignal) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    })).mockResolvedValue({ status: 'unavailable', reason: 'provider-failed', error });
    const { result, rerender } = renderSearchHook(
      ({ query }) => useCatalogSearch({ identity, expectedKeys, enabled: true, query }),
      { initialProps: { query: '境' } },
    );
    await waitFor(() => expect(providerMocks.search).toHaveBeenCalledOnce());
    for (const query of ['境界', '宗门']) {
      rerender({ query });
      await waitFor(() => expect(providerMocks.search).toHaveBeenLastCalledWith(query, expect.any(AbortSignal), expect.anything()));
      await waitFor(() => expect(result.current.state).toMatchObject({ status: 'error', reason: 'provider-failed' }));
    }
    expect(sent.mock.calls).toEqual([[expect.objectContaining({ operation: 'catalog_data_read' }), error]]);
  });

  it('reports search as failed without a session for its version', async () => {
    pageSession = { ...compiledSession, sourceVersion: 'v52' };
    const { result } = renderSearchHook(() => useCatalogSearch({ identity, expectedKeys, query: '境界', enabled: true }));
    await waitFor(() => expect(result.current.state).toMatchObject({ status: 'error', reason: 'provider-failed' }));
    expect(providerMocks.get).not.toHaveBeenCalled();
  });

  it('refreshes the page once when its session is gone and searches the refreshed session', async () => {
    providerMocks.search
      .mockResolvedValueOnce({ status: 'unavailable', reason: 'stale-resource', error: new Error('gone') })
      .mockResolvedValue(successfulSearch('lore:1'));
    const { result, rerender } = renderSearchHook(() => useCatalogSearch({ identity, expectedKeys, query: '境界', enabled: true }));
    await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
    expect(providerMocks.reset).toHaveBeenCalledWith(identity, {
      searchRevision: compiledSession.searchRevision,
      token: compiledSession.token,
    });
    expect(result.current.state).toEqual({ status: 'loading' });

    const refreshed = { ...compiledSession, token: 'c'.repeat(64) };
    pageSession = refreshed;
    rerender();
    await waitFor(() => expect(result.current.state).toMatchObject({
      status: 'ready', hits: [expect.objectContaining({ key: 'lore:1' })],
    }));
    expect(providerMocks.get).toHaveBeenLastCalledWith(identity, {
      searchRevision: refreshed.searchRevision,
      token: refreshed.token,
    }, expectedKeys);
    expect(router.refresh).toHaveBeenCalledOnce();
  });

  it('refreshes only the session of a page that loaded it itself', async () => {
    providerMocks.search
      .mockResolvedValueOnce({ status: 'unavailable', reason: 'stale-resource', error: new Error('gone') })
      .mockResolvedValue(successfulSearch('lore:1'));
    const refreshSession = vi.fn();
    let session = compiledSession;
    const { result, rerender } = renderHook(
      () => useCatalogSearch({ identity, expectedKeys, query: '境界', enabled: true }),
      { wrapper: ({ children }) => <CatalogSearchSessionProvider session={session} refresh={refreshSession}>{children}</CatalogSearchSessionProvider> },
    );
    await waitFor(() => expect(refreshSession).toHaveBeenCalledOnce());
    expect(router.refresh).not.toHaveBeenCalled();

    session = { ...compiledSession, token: 'c'.repeat(64) };
    rerender();
    await waitFor(() => expect(result.current.state).toMatchObject({ status: 'ready' }));
    expect(refreshSession).toHaveBeenCalledOnce();
  });

  it('reports a refreshed session that is gone again as stale without another refresh', async () => {
    providerMocks.search.mockResolvedValue({ status: 'unavailable', reason: 'stale-resource', error: new Error('gone') });
    const { result, rerender } = renderSearchHook(() => useCatalogSearch({ identity, expectedKeys, query: '境界', enabled: true }));
    await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());

    // A page cached before the refresh supplies an equal session, as a new object.
    pageSession = { ...compiledSession };
    rerender();
    await waitFor(() => expect(result.current.state).toEqual({
      status: 'error', reason: 'stale-resource', recoverable: false,
    }));
    expect(providerMocks.search).toHaveBeenCalledTimes(2);
    expect(router.refresh).toHaveBeenCalledOnce();
    // The first one was only a page older than the published catalog.
    expect(sent).toHaveBeenCalledOnce();
  });

});
