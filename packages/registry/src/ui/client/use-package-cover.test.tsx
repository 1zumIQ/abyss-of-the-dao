/** @vitest-environment jsdom */

import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { WorkshopConsumerRegistryClient } from '@daoyuan/registry/client';
import {
  consumerDirectoryPageCodec,
  type ConsumerDirectoryPageV1,
} from '@daoyuan/registry/domain/public-index-query';
import {
  WorkshopConsumerRegistryContext,
  type WorkshopConsumerRegistryContextValue,
} from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';

import { usePackageCover } from './use-package-cover';

const cover = {
  url: 'https://content.example.test/packages/opening/cover.webp',
  width: 600,
  height: 800,
  blurDataURL: 'data:image/webp;base64,AAAA',
};

function directoryItem(packageId: string, thumbnail: typeof cover | null, publishedAt: string) {
  return {
    packageId,
    type: 'dlc' as const,
    publisher: null,
    thumbnail,
    latestRelease: {
      version: '1.0.0',
      displayName: packageId,
      summary: `${packageId} summary`,
      tags: [],
      publishedAt,
    },
    recentAvailableVersions: ['1.0.0'],
  };
}

/** The signed Registry index search: answers a directory query with this page, or fails. */
function directoryIndex(page: ConsumerDirectoryPageV1 | Error): WorkshopConsumerRegistryClient {
  return {
    query: async (query) => {
      if (page instanceof Error) throw page;
      if (query.kind !== 'directory') throw new TypeError(`Unexpected ${query.kind} query`);
      return { kind: 'directory', projection: consumerDirectoryPageCodec.encode(page) };
    },
  } as WorkshopConsumerRegistryClient;
}

function renderCover(
  packageId: string,
  consumerRegistry: WorkshopConsumerRegistryClient,
  status: WorkshopConsumerRegistryContextValue['status'] = 'ready',
) {
  const registry: WorkshopConsumerRegistryContextValue = {
    status,
    failureReason: null,
    registrySnapshotSource: status === 'ready' ? 'current' : null,
    readOnly: status !== 'ready',
    consumerRegistry,
    releaseContent: { matchesEntries: vi.fn(), open: vi.fn(), query: vi.fn() },
    retry: vi.fn(),
    copyPinnedBytesForPreview: vi.fn(),
  };
  return renderHook(() => usePackageCover(packageId), {
    wrapper: ({ children }: Readonly<{ children: ReactNode }>) => (
      <WorkshopConsumerRegistryContext.Provider value={registry}>{children}</WorkshopConsumerRegistryContext.Provider>
    ),
  });
}

describe('package cover lookup', () => {
  it('is pending until the index answers', () => {
    const unanswered = { query: () => new Promise<never>(() => undefined) } as WorkshopConsumerRegistryClient;
    const view = renderCover('dlc:daoyuan.opening', unanswered);

    expect(view.result.current).toEqual({ status: 'pending' });
  });

  it('returns the exact package cover among broader search matches', async () => {
    const view = renderCover('dlc:daoyuan.opening', directoryIndex({
      items: [
        directoryItem('dlc:daoyuan.opening_extra', null, '2026-07-21T00:00:00.000Z'),
        directoryItem('dlc:daoyuan.opening', cover, '2026-07-20T00:00:00.000Z'),
      ],
      nextCursor: null,
    }));

    await waitFor(() => expect(view.result.current).toEqual({ status: 'ready', thumbnail: cover }));
  });

  it('falls back to the placeholder cover when the lookup fails', async () => {
    const view = renderCover('dlc:daoyuan.opening', directoryIndex(new Error('Registry query failed')));

    await waitFor(() => expect(view.result.current).toEqual({ status: 'ready', thumbnail: null }));
  });

  it.each(['failed', 'expired'] as const)('settles on the placeholder cover when the Registry is %s', (status) => {
    const view = renderCover('dlc:daoyuan.opening', directoryIndex({ items: [], nextCursor: null }), status);

    expect(view.result.current).toEqual({ status: 'ready', thumbnail: null });
  });
});
