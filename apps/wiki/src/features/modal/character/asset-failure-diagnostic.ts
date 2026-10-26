'use client';

import { useEffect } from 'react';
import type { VersionKey } from '@daoyuan/content/versioning';

import { reportWikiClientFailure, wikiClientFailureIdFor } from '@daoyuan/wiki-observability/client';

import type { WikiCatalogDataError } from '@/shared/catalog/http';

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

/**
 * Copyable facts of a failed asset read under the ID its report uses: no
 * response body or catalog content.
 */
export function formatWikiCatalogAssetFailure(
  error: WikiCatalogDataError,
  resource: WikiCatalogAssetResource,
  version: VersionKey,
): string {
  const failureId = wikiClientFailureIdFor(error);
  return [
    ...(failureId === null ? [] : [`Diagnostic ID: ${failureId}`]),
    'Operation: catalog_asset_read',
    `Resource: ${resource}`,
    `Version: ${version}`,
    `Reason: ${error.kind}`,
    `HTTP status: ${error.status ?? 'none'}`,
  ].join('\n');
}
