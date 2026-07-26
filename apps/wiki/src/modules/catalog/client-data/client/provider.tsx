'use client';

import { useMemo, type ReactNode } from 'react';
import { SWRConfig, type SWRConfiguration } from 'swr';

import type { WikiCatalogDataError } from './http';

export function createWikiCatalogDataConfiguration(): SWRConfiguration<
  unknown,
  WikiCatalogDataError
> {
  return {
    provider: () => new Map(),
    refreshInterval: 0,
    refreshWhenHidden: false,
    refreshWhenOffline: false,
    revalidateIfStale: false,
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    shouldRetryOnError: false,
  };
}

export function WikiCatalogDataProvider({
  children,
}: Readonly<{ children: ReactNode }>) {
  const configuration = useMemo(
    () => createWikiCatalogDataConfiguration(),
    [],
  );

  return <SWRConfig value={configuration}>{children}</SWRConfig>;
}
