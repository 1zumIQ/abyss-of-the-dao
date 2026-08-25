'use client';

import { useEffect, useRef } from 'react';
import type { VersionKey } from '@daoyuan/catalog/versioning';

import type { WikiCatalogDataError } from './http';

export type WikiCatalogAssetResource = 'character' | 'links';

export function useWikiCatalogAssetFailureDiagnostic({
  error,
  pathname,
  resource,
  version,
}: Readonly<{
  error: WikiCatalogDataError | undefined;
  pathname: string;
  resource: WikiCatalogAssetResource;
  version: VersionKey;
}>): void {
  const reportedErrorRef = useRef<WikiCatalogDataError | undefined>(undefined);

  useEffect(() => {
    if (error === undefined || reportedErrorRef.current === error) return;
    reportedErrorRef.current = error;

    console.error('[Wiki Catalog] asset request failed', {
      code: 'WIKI_CATALOG_ASSET_REQUEST_FAILED',
      resource,
      version,
      kind: error.kind,
      status: error.status,
      pathname,
    });
  }, [error, pathname, resource, version]);
}
