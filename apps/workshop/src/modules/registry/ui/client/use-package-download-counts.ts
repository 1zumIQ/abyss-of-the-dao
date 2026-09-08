'use client';

import { useMemo } from 'react';
import useSWR from 'swr';

import {
  packageDownloadCountCodec,
  packageDownloadCountEnvelopeSchemaV1,
  packageDownloadCountsCodec,
  packageDownloadCountsEnvelopeSchemaV1,
  registryPackageDownloadCountApiPath,
  registryPackageDownloadCountsApiUrl,
} from '@/modules/registry/domain';
import {
  requestWorkshopData,
  workshopDataKeys,
} from '@/modules/client-data';

async function readPackageDownloadCounts(packageIds: readonly string[]) {
  const envelope = await requestWorkshopData(
    registryPackageDownloadCountsApiUrl(packageIds),
    packageDownloadCountsEnvelopeSchemaV1,
    { cache: 'default', credentials: 'omit' },
  );
  return packageDownloadCountsCodec.decode(envelope).data;
}

async function readPackageDownloadCount(packageId: string) {
  const envelope = await requestWorkshopData(
    registryPackageDownloadCountApiPath(packageId),
    packageDownloadCountEnvelopeSchemaV1,
    { cache: 'default', credentials: 'omit' },
  );
  return packageDownloadCountCodec.decode(envelope).data;
}

function dataWithoutError<Data>(
  state: Readonly<{ data?: Data; error?: unknown }>,
): Data | undefined {
  return state.error === undefined ? state.data : undefined;
}

export function usePackageDownloadCounts(
  packageIds: readonly string[],
): ReadonlyMap<string, number> | null {
  const canonicalPackageIds = useMemo(
    () => [...packageIds].sort(),
    [packageIds],
  );
  const state = useSWR(
    canonicalPackageIds.length === 0
      ? null
      : workshopDataKeys.registryDownloadCounts(canonicalPackageIds),
    () => readPackageDownloadCounts(canonicalPackageIds),
  );
  const data = dataWithoutError(state);
  return useMemo(() => (
    data
      ? new Map(data.items.map((item) => [item.packageId, item.downloadCount]))
      : null
  ), [data]);
}

export function usePackageDownloadCount(packageId: string): number | null {
  const state = useSWR(
    workshopDataKeys.registryPackageDownloadCount(packageId),
    () => readPackageDownloadCount(packageId),
  );
  return dataWithoutError(state)?.downloadCount ?? null;
}
