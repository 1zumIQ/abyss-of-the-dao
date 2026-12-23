/** @vitest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type ConsumerDirectoryPageV1,
} from '@daoyuan/registry/domain/public-index-query';
import {
  packageListQueryCodec,
} from '@daoyuan/registry/domain/contracts';
import {
  WorkshopConsumerRegistryContext,
  type WorkshopConsumerRegistryContextValue,
} from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';

import { registryQueryFailure } from '../../../../testing/registry-query-failure';
import { useDirectoryCollection } from './use-directory-collection';

function directoryPage(
  packageIds: readonly string[],
  nextCursor: string | null,
): ConsumerDirectoryPageV1 {
  return {
    items: packageIds.map((packageId) => ({
      packageId,
      type: 'dlc' as const,
      publisher: null,
      thumbnail: null,
      latestRelease: {
        version: '1.0.0',
        displayName: packageId,
        summary: `${packageId} summary`,
        tags: [],
        publishedAt: '2026-07-20T00:00:00.000Z',
      },
      recentAvailableVersions: ['1.0.0'],
    })),
    nextCursor,
  };
}

/** A directory query scope; the collection cache keys on it. */
function directoryQuery(tag: 'story' | 'character' | 'gameplay' | null) {
  return {
    kind: 'directory' as const,
    query: packageListQueryCodec.encode({ cursor: null, type: 'all', tag, query: null, limit: 60 }),
  };
}

const firstPage = directoryPage(['dlc:daoyuan.alpha', 'dlc:daoyuan.beta'], 'page-2');
const secondPage = directoryPage(['dlc:daoyuan.gamma'], null);
const collectedIds = ['dlc:daoyuan.alpha', 'dlc:daoyuan.beta', 'dlc:daoyuan.gamma'];

type CursorQuery = Readonly<{ query: { data: { cursor: string | null } } }>;

/** The Registry client is the network boundary: it serves pages by cursor from an in-memory map. */
let pages: Map<string | null, ConsumerDirectoryPageV1>;
let unavailable: boolean;
const query = vi.fn();
async function serveDirectoryPage(input: CursorQuery) {
  if (unavailable) throw registryQueryFailure();
  const page = pages.get(input.query.data.cursor);
  if (!page) throw new Error(`No page for cursor ${input.query.data.cursor}`);
  return { kind: 'directory', projection: page };
}

/** Preserve Registry client identity within each case for session-shared completion state. */
let registry: WorkshopConsumerRegistryContextValue;

function useStatus(status: 'loading' | 'ready' | 'failed' | 'expired') {
  registry = {
    ...registry,
    status,
    registrySnapshotSource: status === 'ready' || status === 'expired' ? 'current' : null,
  };
}

function Providers({ children }: Readonly<{ children: ReactNode }>) {
  return <WorkshopConsumerRegistryContext.Provider value={registry}>{children}</WorkshopConsumerRegistryContext.Provider>;
}

function renderCollection(page: ConsumerDirectoryPageV1, scope: ReturnType<typeof directoryQuery>) {
  return renderHook(
    ({ first }: { first: ConsumerDirectoryPageV1 }) => useDirectoryCollection(first, scope),
    { initialProps: { first: page }, wrapper: Providers },
  );
}

const idsOf = (items: ConsumerDirectoryPageV1['items']) => items.map((item) => item.packageId);

describe('directory collection walk', () => {
  beforeEach(() => {
    query.mockReset().mockImplementation(serveDirectoryPage);
    pages = new Map([[null, firstPage], ['page-2', secondPage]]);
    unavailable = false;
    registry = {
      status: 'ready',
      failureReason: null,
      registrySnapshotSource: 'current',
      consumerRegistry: { query },
      releaseContent: { matchesEntries: vi.fn(), open: vi.fn(), query: vi.fn() },
      retry: vi.fn(),
      copyPinnedBytesForPreview: vi.fn(),
      cardManifest: vi.fn(),
    };
  });

  it('collects every page of the cursor chain', async () => {
    const view = renderCollection(firstPage, directoryQuery(null));

    await waitFor(() => expect(view.result.current.loading).toBe(false));
    expect(idsOf(view.result.current.items)).toEqual(collectedIds);
    expect(view.result.current.failure).toBeNull();
  });

  it('starts a remount from the remembered complete collection', async () => {
    const scope = directoryQuery('story');
    const view = renderCollection(firstPage, scope);
    await waitFor(() => expect(view.result.current.loading).toBe(false));
    view.unmount();

    // Remounting after route return uses the complete collection immediately without replaying skeleton or cursors.
    const remounted = renderCollection(firstPage, scope);

    expect(remounted.result.current.loading).toBe(false);
    expect(idsOf(remounted.result.current.items)).toEqual(collectedIds);
  });

  it('re-walks from a changed first page instead of serving the old first page collection', async () => {
    const scope = directoryQuery('gameplay');
    const registryFirstPage = directoryPage(['dlc:daoyuan.alpha', 'dlc:daoyuan.fresh'], 'page-2-fresh');
    pages.set('page-2-fresh', directoryPage(['dlc:daoyuan.delta'], null));
    const view = renderCollection(firstPage, scope);
    await waitFor(() => expect(view.result.current.loading).toBe(false));

    // A snapshot first page supersedes a stale shell; changing it must reread the same query scope.
    view.rerender({ first: registryFirstPage });

    await waitFor(() => expect(idsOf(view.result.current.items)).toEqual([
      'dlc:daoyuan.alpha', 'dlc:daoyuan.fresh', 'dlc:daoyuan.delta',
    ]));
  });

  it('serves the remembered collection only to a remount with the same first page cursor', async () => {
    const scope = directoryQuery('character');
    const registryFirstPage = directoryPage(['dlc:daoyuan.alpha', 'dlc:daoyuan.fresh'], 'page-2-fresh');
    pages.set('page-2-fresh', directoryPage(['dlc:daoyuan.delta'], null));
    const view = renderCollection(registryFirstPage, scope);
    await waitFor(() => expect(view.result.current.loading).toBe(false));
    view.unmount();

    const sameCursor = renderCollection(registryFirstPage, scope);
    const otherCursor = renderCollection(firstPage, scope);

    expect(idsOf(sameCursor.result.current.items)).toEqual(['dlc:daoyuan.alpha', 'dlc:daoyuan.fresh', 'dlc:daoyuan.delta']);
    expect(otherCursor.result.current.loading).toBe(true);
    expect(idsOf(otherCursor.result.current.items)).toEqual(idsOf(firstPage.items));
    await waitFor(() => expect(otherCursor.result.current.loading).toBe(false));
  });

  it('re-walks after the snapshot session leaves ready', async () => {
    const scope = directoryQuery('story');
    const view = renderCollection(firstPage, scope);
    await waitFor(() => expect(view.result.current.loading).toBe(false));
    view.unmount();

    // Expiry retry replaces the snapshot, so completed collection state cannot represent the new snapshot.
    useStatus('loading');
    const expired = renderCollection(firstPage, scope);
    expect(expired.result.current.loading).toBe(true);
    useStatus('ready');
    expired.rerender({ first: firstPage });

    expect(expired.result.current.loading).toBe(true);
    await waitFor(() => expect(expired.result.current.loading).toBe(false));
    expect(idsOf(expired.result.current.items)).toEqual(collectedIds);
  });

  it.each(['failed', 'expired'] as const)(
    'keeps the first page readable when the Registry is %s',
    (status) => {
      useStatus(status);
      const view = renderCollection(firstPage, directoryQuery('story'));

      expect(view.result.current.items).toEqual(firstPage.items);
      expect(view.result.current.loading).toBe(false);
      expect(view.result.current.failure).toBeNull();
      expect(view.result.current.unavailable).toBe(true);
    },
  );

  it('keeps the first page readable when the walk fails', async () => {
    unavailable = true;
    const view = renderCollection(firstPage, directoryQuery('character'));

    await waitFor(() => expect(view.result.current.failure).not.toBeNull());
    expect(idsOf(view.result.current.items)).toEqual(idsOf(firstPage.items));
    expect(view.result.current.loading).toBe(false);
  });

  it('keeps the pages it read when a later one fails, and names the failure', async () => {
    pages.set('page-2', { ...secondPage, nextCursor: 'page-2' });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const view = renderCollection(firstPage, directoryQuery('gameplay'));

    await waitFor(() => expect(view.result.current.failure).toMatchObject({
      operation: 'collect_directory', reason: 'cursor-repeated', failureId: expect.any(String),
    }));

    expect(idsOf(view.result.current.items)).toEqual(collectedIds);
    expect(console.error).toHaveBeenCalledOnce();
  });

  it('does not remember a failed walk, so a remount walks again', async () => {
    const scope = directoryQuery('character');
    unavailable = true;
    const view = renderCollection(firstPage, scope);
    await waitFor(() => expect(view.result.current.failure).not.toBeNull());
    view.unmount();

    // Do not cache failure; remount reads the cursor chain again instead of reusing the failed result.
    const remounted = renderCollection(firstPage, scope);

    expect(remounted.result.current.loading).toBe(true);
    expect(remounted.result.current.failure).toBeNull();
    await waitFor(() => expect(remounted.result.current.failure).not.toBeNull());
  });

  it('completes the collection when a failed walk is retried', async () => {
    unavailable = true;
    const view = renderCollection(firstPage, directoryQuery('character'));
    await waitFor(() => expect(view.result.current.failure).not.toBeNull());
    unavailable = false;

    act(() => view.result.current.retry());

    await waitFor(() => expect(view.result.current.loading).toBe(false));
    expect(view.result.current.failure).toBeNull();
    expect(idsOf(view.result.current.items)).toEqual(collectedIds);
  });
});
