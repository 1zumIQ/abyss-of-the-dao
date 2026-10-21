'use client';

import { useEffect } from 'react';
import type { VersionKey } from '@daoyuan/catalog/versioning';

import { reportWikiClientFailure } from '@/platform/observability/client-failure';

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
  useEffect(() => {
    if (error === undefined) return;

    reportWikiClientFailure(error, 'catalog_asset_read', { details: {
      code: 'WIKI_CATALOG_ASSET_REQUEST_FAILED',
      resource,
      version,
      kind: error.kind,
      status: error.status,
      pathname,
    } });
  }, [error, pathname, resource, version]);
}
