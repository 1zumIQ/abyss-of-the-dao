/** @vitest-environment jsdom */

import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  consumerDirectoryPageCodec,
  type ConsumerDirectoryPageV1,
} from '@daoyuan/registry/domain/public-index-query';

import { usePackageCover } from './use-package-cover';

const mockedRegistry = vi.hoisted(() => ({
  query: vi.fn(),
  context: { value: {} as Record<string, unknown> },
}));

vi.mock(
  '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext',
  () => ({
    useWorkshopConsumerRegistry: () => mockedRegistry.context.value,
  }),
);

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

function useStatus(status: 'loading' | 'ready' | 'failed' | 'expired') {
  mockedRegistry.context.value = {
    consumerRegistry: { query: mockedRegistry.query },
    status,
  };
}

describe('package cover lookup', () => {
  beforeEach(() => {
    mockedRegistry.query.mockReset();
    useStatus('ready');
  });

  it('returns the exact package cover among broader search matches', async () => {
    const page: ConsumerDirectoryPageV1 = {
      items: [
        directoryItem('dlc:daoyuan.opening_extra', null, '2026-07-21T00:00:00.000Z'),
        directoryItem('dlc:daoyuan.opening', cover, '2026-07-20T00:00:00.000Z'),
      ],
      nextCursor: null,
    };
    mockedRegistry.query.mockResolvedValue({
      kind: 'directory',
      projection: consumerDirectoryPageCodec.encode(page),
    });

    const view = renderHook(() => usePackageCover('dlc:daoyuan.opening'));

    expect(view.result.current).toEqual({ status: 'pending' });
    await waitFor(() => expect(view.result.current).toEqual({ status: 'ready', thumbnail: cover }));
    expect(mockedRegistry.query).toHaveBeenCalledWith(expect.objectContaining({ kind: 'directory' }));
  });

  it('falls back to the placeholder cover when the lookup fails', async () => {
    mockedRegistry.query.mockRejectedValue(new Error('Registry query failed'));

    const view = renderHook(() => usePackageCover('dlc:daoyuan.opening'));

    await waitFor(() => expect(view.result.current).toEqual({ status: 'ready', thumbnail: null }));
  });

  it('settles on the placeholder cover when the Registry cannot become ready', () => {
    useStatus('failed');

    const view = renderHook(() => usePackageCover('dlc:daoyuan.opening'));

    expect(view.result.current).toEqual({ status: 'ready', thumbnail: null });
    expect(mockedRegistry.query).not.toHaveBeenCalled();
  });
});
