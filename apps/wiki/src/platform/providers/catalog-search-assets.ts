import 'server-only';

import type { ConcreteVersionKey } from '@daoyuan/catalog/versioning';

import { wikiResponseHeaders } from './response-headers';

const CATALOG_SEARCH_ASSET_PREFIX = '/_daoyuan/catalog-search';

export function catalogSearchAssetPath(
  version: ConcreteVersionKey,
  fileName: string,
): string {
  return `${CATALOG_SEARCH_ASSET_PREFIX}/${version}/${fileName}`;
}

export function rejectDirectCatalogSearchAssetRequest(
  request: Request,
): Response | null {
  const pathname = new URL(request.url).pathname;
  if (
    pathname !== CATALOG_SEARCH_ASSET_PREFIX
    && !pathname.startsWith(`${CATALOG_SEARCH_ASSET_PREFIX}/`)
  ) {
    return null;
  }
  return new Response(null, {
    status: 404,
    headers: wikiResponseHeaders({ 'Cache-Control': 'no-store' }),
  });
}
