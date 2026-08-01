import 'server-only';

import type { ConcreteVersionKey } from '@daoyuan/catalog/versioning';

const CATALOG_SEARCH_ASSET_PREFIX = '/_daoyuan/catalog-search';
const NO_STORE_HEADERS = Object.freeze({ 'Cache-Control': 'no-store' });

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
  return new Response(null, { status: 404, headers: NO_STORE_HEADERS });
}
