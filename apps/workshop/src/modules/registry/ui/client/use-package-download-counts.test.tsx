/** @vitest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { SWRConfig, useSWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  packageDownloadCountCodec,
  packageDownloadCountsCodec,
  registryPackageDownloadCountApiPath,
  registryPackageDownloadCountsApiUrl,
} from '@/modules/registry/domain';
import {
  workshopDataKeys,
} from '@/modules/client-data';

import {
  usePackageDownloadCount,
  usePackageDownloadCounts,
} from './use-package-download-counts';

const fetch = vi.fn<typeof globalThis.fetch>();

const asOf = '2026-08-23T00:00:00.000Z';
const packageId = 'dlc:daoyuan.alpha';

function createWrapper() {
  const cache = new Map();
  return function Wrapper({ children }: Readonly<{ children: ReactNode }>) {
    return (
      <SWRConfig value={{
        dedupingInterval: 0,
        provider: () => cache,
        shouldRetryOnError: false,
      }}>
        {children}
      </SWRConfig>
    );
  };
}

describe('package download count hooks', () => {
  beforeEach(() => {
    fetch.mockReset();
    vi.stubGlobal('fetch', fetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('loads every count across API batch boundaries', async () => {
    const packageIds = Array.from({ length: 125 }, (_, index) => `dlc:daoyuan.item${String(index).padStart(3, '0')}`);
    fetch.mockImplementation(async (input) => {
      const ids = new URL(String(input), 'http://localhost').searchParams.getAll('packageId');
      expect(ids.length).toBeLessThanOrEqual(60);
      return Response.json(packageDownloadCountsCodec.encode({
        asOf, items: ids.map((id) => ({ packageId: id, downloadCount: 4 })),
      }));
    });
    const view = renderHook(() => usePackageDownloadCounts(packageIds), { wrapper: createWrapper() });
    await waitFor(() => expect(view.result.current.counts?.size).toBe(125));
    expect(view.result.current.counts?.get(packageIds[124])).toBe(4);
  });

  it('withdraws a stale package count when revalidation fails', async () => {
    fetch
      .mockResolvedValueOnce(Response.json(packageDownloadCountCodec.encode({
        asOf,
        packageId,
        downloadCount: 4,
      })))
      .mockResolvedValueOnce(Response.json({
        schemaVersion: 1,
        data: { code: 'PACKAGE_NOT_FOUND', message: 'Registry package is unavailable' },
      }, { status: 404 }));
    const view = renderHook(() => {
      const count = usePackageDownloadCount(packageId);
      const { mutate } = useSWRConfig();
      return {
        count,
        revalidate: () => mutate(
          workshopDataKeys.registryPackageDownloadCount(packageId),
        ),
      };
    }, { wrapper: createWrapper() });

    await waitFor(() => expect(view.result.current.count).toBe(4));
    expect(fetch).toHaveBeenCalledWith(
      registryPackageDownloadCountApiPath(packageId),
      expect.objectContaining({ cache: 'default', credentials: 'omit' }),
    );
    await act(async () => {
      await view.result.current.revalidate().catch(() => undefined);
    });

    await waitFor(() => expect(view.result.current.count).toBeNull());
  });

  it('withdraws stale directory counts when revalidation fails', async () => {
    fetch
      .mockResolvedValueOnce(Response.json(packageDownloadCountsCodec.encode({
        asOf,
        items: [{ packageId, downloadCount: 4 }],
      })))
      .mockRejectedValueOnce(new TypeError('Network unavailable'));
    const view = renderHook(() => {
      const { counts } = usePackageDownloadCounts([packageId]);
      const { mutate } = useSWRConfig();
      return {
        counts,
        revalidate: () => mutate(
          workshopDataKeys.registryDownloadCounts([packageId]),
        ),
      };
    }, { wrapper: createWrapper() });

    await waitFor(() => expect(view.result.current.counts?.get(packageId)).toBe(4));
    expect(fetch).toHaveBeenCalledWith(
      registryPackageDownloadCountsApiUrl([packageId]),
      expect.objectContaining({ cache: 'default', credentials: 'omit' }),
    );
    await act(async () => {
      await view.result.current.revalidate().catch(() => undefined);
    });

    await waitFor(() => expect(view.result.current.counts).toBeNull());
  });
});
