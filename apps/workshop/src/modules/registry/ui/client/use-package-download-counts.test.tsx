/** @vitest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { SWRConfig, useSWRConfig } from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  packageDownloadCountCodec,
  packageDownloadCountsCodec,
} from '@/modules/registry/domain';
import {
  workshopDataKeys,
  WorkshopDataError,
} from '@/modules/client-data';

import {
  usePackageDownloadCount,
  usePackageDownloadCounts,
} from './use-package-download-counts';

const mockedClientData = vi.hoisted(() => ({
  requestWorkshopData: vi.fn(),
}));

vi.mock('@/modules/client-data', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/modules/client-data')>(),
  requestWorkshopData: mockedClientData.requestWorkshopData,
}));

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
    mockedClientData.requestWorkshopData.mockReset();
  });

  it('withdraws a stale package count when revalidation fails', async () => {
    mockedClientData.requestWorkshopData
      .mockResolvedValueOnce(packageDownloadCountCodec.encode({
        asOf,
        packageId,
        downloadCount: 4,
      }))
      .mockRejectedValueOnce(new WorkshopDataError(
        'http',
        'Registry package is unavailable',
        404,
        'PACKAGE_NOT_FOUND',
      ));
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
    await act(async () => {
      await view.result.current.revalidate().catch(() => undefined);
    });

    await waitFor(() => expect(view.result.current.count).toBeNull());
  });

  it('withdraws stale directory counts when revalidation fails', async () => {
    mockedClientData.requestWorkshopData
      .mockResolvedValueOnce(packageDownloadCountsCodec.encode({
        asOf,
        items: [{ packageId, downloadCount: 4 }],
      }))
      .mockRejectedValueOnce(new WorkshopDataError(
        'network',
        'Network unavailable',
      ));
    const view = renderHook(() => {
      const counts = usePackageDownloadCounts([packageId]);
      const { mutate } = useSWRConfig();
      return {
        counts,
        revalidate: () => mutate(
          workshopDataKeys.registryDownloadCounts([packageId]),
        ),
      };
    }, { wrapper: createWrapper() });

    await waitFor(() => expect(view.result.current.counts?.get(packageId)).toBe(4));
    await act(async () => {
      await view.result.current.revalidate().catch(() => undefined);
    });

    await waitFor(() => expect(view.result.current.counts).toBeNull());
  });
});
