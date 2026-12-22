'use client';

import { useEffect } from 'react';
import type { VersionKey } from '@daoyuan/content/versioning';

import {
  formatWikiFailureReport,
  reportWikiClientFailure,
  wikiClientFailureHandle,
  type WikiClientFailureContext,
  type WikiClientFailureHandle,
} from '@daoyuan/wiki-observability/client';

import type { WikiCatalogDataError } from '@/shared/catalog/http';

export type WikiCatalogAssetResource = 'character' | 'links';

const CATALOG_ASSET_READ = 'catalog_asset_read';

/** A failed asset read under the response's own references; the error states its stage and reason. */
function assetFailureContext(error: WikiCatalogDataError): WikiClientFailureContext {
  return { operation: CATALOG_ASSET_READ, failureId: error.failureId, requestId: error.requestId };
}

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

    reportWikiClientFailure(error, {
      ...assetFailureContext(error),
      httpStatus: error.status,
      details: { resource, version, pathname },
    });
  }, [error, pathname, resource, version]);
}

/**
 * The ID, time and upload of a failed asset read. The report effect above
 * runs first and records its details, so a later upload sends them.
 */
export function wikiCatalogAssetFailureHandle(error: WikiCatalogDataError): WikiClientFailureHandle {
  return wikiClientFailureHandle(error, assetFailureContext(error));
}

/**
 * The canonical copied report of a failed asset read under the ID its report
 * uses: no response body or catalog content.
 */
export function formatWikiCatalogAssetFailure(
  error: WikiCatalogDataError,
  resource: WikiCatalogAssetResource,
  version: VersionKey,
): string {
  const { failureId, occurredAt } = wikiCatalogAssetFailureHandle(error);
  return formatWikiFailureReport({
    reference: failureId,
    time: occurredAt,
    operation: CATALOG_ASSET_READ,
    stage: error.stage,
    reason: error.reason,
    httpStatus: error.status,
    rayId: error.requestId,
    facts: [['Resource', resource], ['Version', version]],
    error,
  });
}
