'use client';

import { useMemo, type ReactNode } from 'react';
import { SWRConfig } from 'swr';

export function WikiCatalogDataProvider({
  children,
}: Readonly<{ children: ReactNode }>) {
  const configuration = useMemo(
    () => ({ provider: () => new Map(), shouldRetryOnError: false }),
    [],
  );

  return <SWRConfig value={configuration}>{children}</SWRConfig>;
}
