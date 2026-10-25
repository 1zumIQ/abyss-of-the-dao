'use client';

import { useMemo } from 'react';
import useSWR from 'swr';

import {
  packageDownloadCountCodec,
  packageDownloadCountEnvelopeSchemaV1,
  PackageDownloadCountsMaxItems,
  packageDownloadCountsCodec,
  packageDownloadCountsEnvelopeSchemaV1,
  registryPackageDownloadCountApiPath,
  registryPackageDownloadCountsApiUrl,
} from '@/modules/registry/domain';
import { requestWorkshopData } from '@daoyuan/workshop-client/data';
import { registryDataKeys } from './data-keys';

async function readPackageDownloadCounts(packageIds: readonly string[]) {
  const items = [];
  for (let offset = 0; offset < packageIds.length; offset += PackageDownloadCountsMaxItems) {
    const envelope = await requestWorkshopData(
      registryPackageDownloadCountsApiUrl(packageIds.slice(offset, offset + PackageDownloadCountsMaxItems)),
      packageDownloadCountsEnvelopeSchemaV1,
      { cache: 'default', credentials: 'omit' },
    );
    items.push(...packageDownloadCountsCodec.decode(envelope).data.items);
  }
  return { items };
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
) : Readonly<{
  counts: ReadonlyMap<string, number> | null;
  failed: boolean;
  retry: () => void;
}> {
  const canonicalPackageIds = useMemo(
    () => [...packageIds].sort(),
    [packageIds],
  );
  const state = useSWR(
    canonicalPackageIds.length === 0
      ? null
      : registryDataKeys.downloadCounts(canonicalPackageIds),
    () => readPackageDownloadCounts(canonicalPackageIds),
  );
  const data = dataWithoutError(state);
  const counts = useMemo(() => (
    data
      ? new Map(data.items.map((item) => [item.packageId, item.downloadCount]))
      : null
  ), [data]);
  return { counts, failed: state.error !== undefined, retry: () => { void state.mutate().catch(() => undefined); } };
}

export function usePackageDownloadCount(packageId: string): number | null {
  const state = useSWR(
    registryDataKeys.packageDownloadCount(packageId),
    () => readPackageDownloadCount(packageId),
  );
  return dataWithoutError(state)?.downloadCount ?? null;
}
