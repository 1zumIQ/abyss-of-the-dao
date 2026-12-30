/** @vitest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';
import { useMemo, type ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  WorkshopConsumerRegistryQueryResultV1,
  WorkshopConsumerRegistryQueryV1,
} from '@daoyuan/registry/client';
import {
  consumerDirectoryPageCodec,
  consumerPublisherPageCodec,
  type ConsumerDirectoryPageV1,
} from '@daoyuan/registry/domain/public-index-query';
import {
  packageListQueryCodec,
  publisherPackageListQueryCodec,
} from '@daoyuan/registry/domain/contracts';
import {
  WorkshopConsumerRegistryContext,
  type WorkshopConsumerRegistryContextValue,
} from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';

import { registryQueryFailure } from '../../../testing/registry-query-failure';
import {
  usePinnedDirectoryProjection,
  usePinnedPublisherProjection,
} from './use-pinned-consumer-projection';

type QueryOutcome = Readonly<{ resolve(result: WorkshopConsumerRegistryQueryResultV1): void; reject(reason: unknown): void }>;

/**
 * The Registry session boundary. Each query waits until a test settles the latest one, so a test controls when
 * the pinned Index answers; superseded reads stay pending.
 */
function createRegistrySession() {
  const queries: QueryOutcome[] = [];
  let pendingRetry: ((succeeded: boolean) => void) | null = null;
  const session = {
    retries: 0,
    value: {} as WorkshopConsumerRegistryContextValue,
    get pendingQueries() { return queries.length; },
    answer(result: WorkshopConsumerRegistryQueryResultV1) { queries.pop()!.resolve(result); },
    fail() { queries.pop()!.reject(registryQueryFailure()); },
    settleRetry(succeeded: boolean) { pendingRetry?.(succeeded); pendingRetry = null; },
    update(changes: Partial<WorkshopConsumerRegistryContextValue>) { session.value = { ...session.value, ...changes }; },
  };
  session.value = {
    status: 'ready',
    failureReason: null,
    registrySnapshotSource: 'current',
    consumerRegistry: {
      query: () => new Promise((resolve, reject) => { queries.push({ resolve, reject }); }),
      collection: vi.fn(),
      packageCover: vi.fn(), packageName: vi.fn(),
    },
    releaseContent: { matchesEntries: vi.fn(), open: vi.fn(), query: vi.fn() },
    retry: () => {
      session.retries += 1;
      return new Promise<boolean>((resolve) => { pendingRetry = resolve; });
    },
    copyPinnedBytesForPreview: vi.fn(),
  };
  return session;
}

let registry: ReturnType<typeof createRegistrySession>;

function RegistrySession({ children }: Readonly<{ children: ReactNode }>) {
  return <WorkshopConsumerRegistryContext.Provider value={registry.value}>{children}</WorkshopConsumerRegistryContext.Provider>;
}

function directoryPage(name: string, version: string): ConsumerDirectoryPageV1 {
  return {
    items: [{
      packageId: `dlc:daoyuan.${name.toLowerCase().replaceAll(' ', '_')}`,
      type: 'dlc',
      publisher: null,
      thumbnail: null,
      latestRelease: {
        version,
        displayName: name,
        summary: `${name} summary`,
        tags: ['story'],
        publishedAt: '2026-07-20T00:00:00.000Z',
      },
      recentAvailableVersions: [version],
    }],
    nextCursor: null,
  };
}

const encodedPage = (name: string, version = '1.0.0') => consumerDirectoryPageCodec.encode(directoryPage(name, version));
const directoryResult = (name: string): WorkshopConsumerRegistryQueryResultV1 => ({
  kind: 'directory',
  projection: directoryPage(name, '2.0.0'),
});

const directoryQuery = (query: string | null): WorkshopConsumerRegistryQueryV1 => ({
  kind: 'directory',
  query: packageListQueryCodec.encode({ query, type: 'all', tag: null, cursor: null, limit: 30 }),
});
const allQuery = directoryQuery(null);

type DirectoryProps = Readonly<{ initialProjection: unknown | null; query: WorkshopConsumerRegistryQueryV1; routeKey: string }>;

function renderDirectory(props: DirectoryProps) {
  return renderHook((current: DirectoryProps) => usePinnedDirectoryProjection(current), {
    initialProps: props,
    wrapper: RegistrySession,
  });
}

type PublisherProps = Readonly<{ publisherId: string; initialProjection: unknown | null }>;

/** A publisher route: its query is stable for the route, as the page memoizes it. */
function usePublisherRoute({ publisherId, initialProjection }: PublisherProps) {
  const query = useMemo((): WorkshopConsumerRegistryQueryV1 => ({
    kind: 'publisher',
    publisherId,
    query: publisherPackageListQueryCodec.encode({ cursor: null, limit: 30, query: null }),
  }), [publisherId]);
  return usePinnedPublisherProjection({ initialProjection, query, routeKey: `publisher:${publisherId}` });
}

const shownName = (projection: ConsumerDirectoryPageV1 | null) => projection?.items[0]?.latestRelease.displayName ?? null;

beforeEach(() => {
  registry = createRegistrySession();
});

describe('pinned consumer projection before a Registry Index is pinned', () => {
  it('falls back to the server projection when the first Registry read fails', async () => {
    const { result } = renderDirectory({ initialProjection: encodedPage('Server Alpha'), query: allQuery, routeKey: 'directory:all' });

    await act(async () => registry.fail());

    expect(result.current).toMatchObject({ status: 'failed', source: 'server', unavailable: false, interactive: false });
    expect(shownName(result.current.projection)).toBe('Server Alpha');
  });

  it('keeps the first route retryable when another route supersedes its server fallback', async () => {
    const { result } = renderDirectory({ initialProjection: encodedPage('Server Alpha'), query: allQuery, routeKey: 'directory:all' });
    await act(async () => registry.fail());
    renderDirectory({ initialProjection: null, query: directoryQuery('next'), routeKey: 'directory:next' });
    await act(async () => registry.answer(directoryResult('Registry Next')));

    expect(result.current).toMatchObject({ status: 'failed', unavailable: true, projection: null });
    act(() => result.current.retry());
    await act(async () => registry.settleRetry(true));
    await act(async () => registry.answer(directoryResult('Registry Alpha')));
    expect(shownName(result.current.projection)).toBe('Registry Alpha');
  });

  it('shows one loading retry however often it is requested', async () => {
    const { result } = renderDirectory({ initialProjection: encodedPage('Server Alpha'), query: allQuery, routeKey: 'directory:retry' });
    await act(async () => registry.fail());

    act(() => {
      result.current.retry();
      result.current.retry();
    });

    expect(registry.retries).toBe(1);
    expect(result.current.status).toBe('loading');
  });

  it('reads the same route again in place once the Registry recovers', async () => {
    const { result } = renderDirectory({ initialProjection: encodedPage('Server Alpha'), query: allQuery, routeKey: 'directory:retry' });
    await act(async () => registry.fail());
    act(() => result.current.retry());

    await act(async () => registry.settleRetry(true));
    await act(async () => registry.answer(directoryResult('Recovered Registry')));

    expect(result.current).toMatchObject({ status: 'ready', source: 'registry', interactive: true });
    expect(shownName(result.current.projection)).toBe('Recovered Registry');
  });

  it('stays failed without reading again when the Registry does not recover', async () => {
    const { result } = renderDirectory({ initialProjection: encodedPage('Server Alpha'), query: allQuery, routeKey: 'directory:offline' });
    await act(async () => registry.fail());
    act(() => result.current.retry());

    await act(async () => registry.settleRetry(false));

    expect(result.current.status).toBe('failed');
    expect(registry.pendingQueries).toBe(0);
  });
});

describe('pinned consumer projection without a server projection', () => {
  it('shows a failed query as a failure with a retry, not as missing content', async () => {
    const { result } = renderDirectory({ initialProjection: null, query: allQuery, routeKey: 'directory:missing' });

    await act(async () => registry.fail());

    expect(result.current).toMatchObject({
      status: 'failed', source: 'none', unavailable: true,
      failure: { operation: 'query_consumer_registry' },
    });

    act(() => result.current.retry());
    expect(result.current).toMatchObject({ status: 'loading', unavailable: false });
    await act(async () => registry.settleRetry(true));
    await act(async () => registry.answer(directoryResult('Recovered Registry')));
    expect(shownName(result.current.projection)).toBe('Recovered Registry');
  });
});

describe('pinned consumer projection after a Registry Index is pinned', () => {
  async function pinRoute(props: DirectoryProps, name = 'Registry Beta') {
    const view = renderDirectory(props);
    await act(async () => registry.answer(directoryResult(name)));
    await waitFor(() => expect(view.result.current.interactive).toBe(true));
    return view;
  }

  it('keeps the pinned Registry projection, read-only, after the snapshot expires on the same route', async () => {
    const { result, rerender } = await pinRoute({ initialProjection: encodedPage('Server Alpha'), query: allQuery, routeKey: 'directory:all' });

    registry.update({ status: 'expired' });
    rerender({ initialProjection: encodedPage('Server Gamma', '3.0.0'), query: allQuery, routeKey: 'directory:all' });

    expect(result.current).toMatchObject({ source: 'registry', interactive: false });
    expect(shownName(result.current.projection)).toBe('Registry Beta');
  });

  it('makes the pinned route interactive on remount without querying the Index again', async () => {
    const props = { initialProjection: encodedPage('Server Alpha'), query: allQuery, routeKey: 'directory:shared' };
    await pinRoute(props);

    const { result } = renderDirectory(props);

    expect(result.current).toMatchObject({ status: 'ready', source: 'registry', interactive: true });
    expect(registry.pendingQueries).toBe(0);
    // The session still checks whether its Index expired, as after sleep.
    expect(registry.retries).toBe(1);
    expect(shownName(result.current.projection)).toBe('Registry Beta');
  });

  it.each([
    { status: 'expired', interactive: false },
    { status: 'ready', interactive: true },
  ] as const)('is interactive on a settled mount only while the session is ready ($status)', async ({ status, interactive }) => {
    const props = { initialProjection: encodedPage('Server Alpha'), query: allQuery, routeKey: 'directory:shared' };
    const { result, rerender } = await pinRoute(props);

    registry.update({ status });
    rerender(props);

    expect(result.current.interactive).toBe(interactive);
  });

  it('marks every mount of the route failed when a later read fails', async () => {
    const props = { initialProjection: encodedPage('Server Alpha'), query: allQuery, routeKey: 'directory:shared' };
    const first = renderDirectory(props);
    const second = renderDirectory(props);
    await act(async () => registry.answer(directoryResult('Registry Beta')));

    await act(async () => registry.fail());

    expect(first.result.current).toMatchObject({ status: 'failed', interactive: false });
    expect(second.result.current).toMatchObject({ status: 'failed', interactive: false });
  });

  it('remounts a failed route with its cached projection, failed and read-only', async () => {
    const props = { initialProjection: encodedPage('Server Alpha'), query: allQuery, routeKey: 'directory:shared' };
    const first = renderDirectory(props);
    const second = renderDirectory(props);
    await act(async () => registry.answer(directoryResult('Registry Beta')));
    await act(async () => registry.fail());
    first.unmount();
    second.unmount();

    const { result } = renderDirectory(props);

    expect(result.current).toMatchObject({ status: 'failed', source: 'registry', interactive: false });
    expect(shownName(result.current.projection)).toBe('Registry Beta');
  });

  it('renders the server projection on the server without reading the Registry', async () => {
    const view = await pinRoute({ initialProjection: encodedPage('Server Initial'), query: allQuery, routeKey: 'directory:hydration' });
    view.unmount();
    let serverResult: ReturnType<typeof usePinnedDirectoryProjection> | undefined;
    function ServerRender() {
      serverResult = usePinnedDirectoryProjection({
        initialProjection: encodedPage('Server Hydration', '3.0.0'),
        query: allQuery,
        routeKey: 'directory:hydration',
      });
      return null;
    }

    renderToString(<RegistrySession><ServerRender /></RegistrySession>);

    expect(serverResult).toMatchObject({ source: 'server', status: 'loading' });
    expect(shownName(serverResult!.projection)).toBe('Server Hydration');
    expect(registry.pendingQueries).toBe(0);
  });

  it('shows nothing for an uncached route while it reads, rather than another route or the server', async () => {
    const { result, rerender } = await pinRoute({ initialProjection: encodedPage('Server Alpha'), query: allQuery, routeKey: 'directory:all' }, 'Registry Alpha');

    rerender({ initialProjection: encodedPage('Server Second', '3.0.0'), query: directoryQuery('second'), routeKey: 'directory:second' });

    expect(result.current).toMatchObject({ status: 'loading', source: 'none', projection: null });
  });

  it('fails closed on an uncached route whose read fails', async () => {
    const { result, rerender } = await pinRoute({ initialProjection: encodedPage('Server Alpha'), query: allQuery, routeKey: 'directory:all' }, 'Registry Alpha');
    rerender({ initialProjection: encodedPage('Server Second', '3.0.0'), query: directoryQuery('second'), routeKey: 'directory:second' });

    await act(async () => registry.fail());

    expect(result.current).toMatchObject({ status: 'failed', source: 'none', projection: null, unavailable: true });
  });

  it('restores only the cached Registry projection on returning to a pinned route', async () => {
    const { result, rerender } = await pinRoute({ initialProjection: encodedPage('Server Alpha'), query: allQuery, routeKey: 'directory:all' }, 'Registry Alpha');
    rerender({ initialProjection: encodedPage('Server Second', '3.0.0'), query: directoryQuery('second'), routeKey: 'directory:second' });
    await act(async () => registry.fail());

    rerender({ initialProjection: encodedPage('Changed Server Alpha', '4.0.0'), query: allQuery, routeKey: 'directory:all' });
    expect(result.current).toMatchObject({ status: 'ready', source: 'registry', interactive: true });
    expect(shownName(result.current.projection)).toBe('Registry Alpha');
    expect(registry.pendingQueries).toBe(0);
  });

  it('treats an authoritative Registry not-found as pinning, so a later route fails closed', async () => {
    const firstPublisherId = `pub_v1_${'a'.repeat(32)}`;
    const secondPublisherId = `pub_v1_${'b'.repeat(32)}`;
    const { result, rerender } = renderHook(usePublisherRoute, {
      initialProps: { publisherId: firstPublisherId, initialProjection: null } as PublisherProps,
      wrapper: RegistrySession,
    });
    await act(async () => registry.answer({ kind: 'not-found', resource: 'publisher' }));
    expect(result.current.status).toBe('not-found');

    rerender({
      publisherId: secondPublisherId,
      initialProjection: consumerPublisherPageCodec.encode({
        publisher: { publisherId: secondPublisherId, currentDisplayName: 'Server Publisher', currentAvatarUrl: null },
        packages: { items: [], nextCursor: null },
      }),
    });
    await act(async () => registry.fail());

    expect(result.current).toMatchObject({ unavailable: true, projection: null });
  });
});
