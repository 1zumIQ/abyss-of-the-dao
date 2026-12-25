/** @vitest-environment jsdom */

import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  ConsumerCollectionScope,
  ConsumerDirectoryItemV1,
  ConsumerDirectoryPageV1,
} from '@daoyuan/registry/domain/public-index-query';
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

const story: ConsumerCollectionScope = { type: 'all', tag: 'story' };
const character: ConsumerCollectionScope = { type: 'all', tag: 'character' };
/** The prerendered page lists a package the pinned Index no longer does. */
const firstPage = directoryPage(['dlc:daoyuan.alpha', 'dlc:daoyuan.removed'], 'page-2');
const collected = ['dlc:daoyuan.alpha', 'dlc:daoyuan.beta', 'dlc:daoyuan.gamma'];

/** What the session's Index lists for each scope; one it cannot read throws. */
let index: Map<ConsumerCollectionScope, readonly ConsumerDirectoryItemV1[]>;
let registry: WorkshopConsumerRegistryContextValue;

function useStatus(status: WorkshopConsumerRegistryContextValue['status']) {
  registry = {
    ...registry,
    status,
    registrySnapshotSource: status === 'ready' || status === 'expired' ? 'current' : null,
  };
}

function Providers({ children }: Readonly<{ children: ReactNode }>) {
  return <WorkshopConsumerRegistryContext.Provider value={registry}>{children}</WorkshopConsumerRegistryContext.Provider>;
}

function renderCollection(page: ConsumerDirectoryPageV1 = firstPage, scope: ConsumerCollectionScope = story) {
  return renderHook(
    (props: { page: ConsumerDirectoryPageV1; scope: ConsumerCollectionScope }) => useDirectoryCollection(props.page, props.scope),
    { initialProps: { page, scope }, wrapper: Providers },
  );
}

const idsOf = (items: readonly ConsumerDirectoryItemV1[]) => items.map((item) => item.packageId);

describe('directory collection', () => {
  beforeEach(() => {
    index = new Map([
      [story, directoryPage(collected, null).items],
      [character, directoryPage(['dlc:daoyuan.delta'], null).items],
    ]);
    registry = {
      status: 'ready',
      failureReason: null,
      registrySnapshotSource: 'current',
      consumerRegistry: {
        query: vi.fn(),
        collection: (scope) => {
          const items = index.get(scope);
          if (!items) throw registryQueryFailure();
          return items;
        },
        packageCover: vi.fn(),
      },
      releaseContent: { matchesEntries: vi.fn(), open: vi.fn(), query: vi.fn() },
      retry: vi.fn(),
      copyPinnedBytesForPreview: vi.fn(),
      cardManifest: vi.fn(),
    };
  });

  it('replaces the first page with the whole pinned scope on the first render of a ready session', () => {
    const view = renderCollection();

    // A remount after a route return needs the full list at once to restore its scroll position.
    expect(view.result.current.loading).toBe(false);
    expect(idsOf(view.result.current.items)).toEqual(collected);
    expect(view.result.current.failure).toBeNull();
  });

  it('shows the first page as unfinished until the session is ready', () => {
    useStatus('loading');
    const view = renderCollection();
    expect(view.result.current.loading).toBe(true);
    expect(view.result.current.items).toEqual(firstPage.items);

    useStatus('ready');
    view.rerender({ page: firstPage, scope: story });

    expect(view.result.current.loading).toBe(false);
    expect(idsOf(view.result.current.items)).toEqual(collected);
  });

  it('reads the scope the page moves to', () => {
    const view = renderCollection();

    view.rerender({ page: firstPage, scope: character });

    expect(idsOf(view.result.current.items)).toEqual(['dlc:daoyuan.delta']);
  });

  it('keeps a first page that already holds the whole scope', () => {
    const whole = directoryPage(['dlc:daoyuan.only'], null);
    const view = renderCollection(whole);

    expect(view.result.current.items).toBe(whole.items);
    expect(view.result.current.loading).toBe(false);
  });

  it.each(['failed', 'expired'] as const)(
    'keeps the first page readable when the Registry is %s',
    (status) => {
      useStatus(status);
      const view = renderCollection();

      expect(view.result.current.items).toEqual(firstPage.items);
      expect(view.result.current.loading).toBe(false);
      expect(view.result.current.failure).toBeNull();
      expect(view.result.current.unavailable).toBe(true);
    },
  );

  it('keeps the complete list when its snapshot expires under the reader', () => {
    const view = renderCollection();

    useStatus('expired');
    view.rerender({ page: firstPage, scope: story });

    expect(idsOf(view.result.current.items)).toEqual(collected);
    expect(view.result.current.unavailable).toBe(false);
  });

  it('keeps the first page and names the failure when the Index cannot be read, then completes on retry', () => {
    const items = index.get(story)!;
    index.delete(story);
    const view = renderCollection();
    expect(view.result.current.failure).toMatchObject({ operation: 'query_consumer_registry' });
    expect(view.result.current.items).toEqual(firstPage.items);
    expect(view.result.current.loading).toBe(false);

    index.set(story, items);
    act(() => view.result.current.retry());

    expect(view.result.current.failure).toBeNull();
    expect(idsOf(view.result.current.items)).toEqual(collected);
  });
});
