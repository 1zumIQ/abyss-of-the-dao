import 'server-only';

import { catalogSearchRevisions } from '@daoyuan/catalog-data/search-metadata';
import {
  decodeCatalogSearchArtifactResource,
  decodeCatalogSearchManifestResource,
  type CatalogSearchArtifactKind,
  type CatalogSearchManifest,
  type CatalogSearchResource,
  type CatalogSearchScope,
} from '@daoyuan/catalog/search';
import type { ConcreteVersionKey } from '@daoyuan/catalog/versioning';

import { catalogSearchAssetPath } from '../catalog-search-assets';

export {
  rejectDirectCatalogSearchAssetRequest,
} from '../catalog-search-assets';

const CATALOG_SEARCH_ASSET_ORIGIN = 'https://catalog-search-assets.invalid';

async function readCatalogSearchAsset(
  pathname: string,
  request?: Request,
): Promise<Uint8Array<ArrayBuffer>> {
  // Vinext executes its prerender server with Node's ESM loader. Keep the
  // Cloudflare-only scheme out of the eagerly loaded RSC graph; real search
  // requests still resolve the binding from the Workers runtime.
  const { env } = await import('cloudflare:workers');
  const response = await env.ASSETS.fetch(new Request(
    new URL(pathname, request?.url ?? CATALOG_SEARCH_ASSET_ORIGIN),
  ));
  if (!response.ok) {
    throw new Error(`Missing Wiki Catalog search asset: ${pathname}`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

export async function loadCatalogSearchManifest(
  version: ConcreteVersionKey,
  request?: Request,
) {
  const bytes = await readCatalogSearchAsset(catalogSearchAssetPath(
    version,
    'manifest.json',
  ), request);
  return decodeCatalogSearchManifestResource(
    version,
    catalogSearchRevisions[version],
    bytes,
  );
}

export async function loadCatalogSearchArtifact(
  version: ConcreteVersionKey,
  scope: CatalogSearchScope,
  kind: CatalogSearchArtifactKind,
  request?: Request,
  manifest?: CatalogSearchManifest,
): Promise<CatalogSearchResource> {
  const [loadedManifest, bytes] = await Promise.all([
    manifest ?? loadCatalogSearchManifest(version, request).then((loaded) => loaded.manifest),
    readCatalogSearchAsset(catalogSearchAssetPath(
      version,
      `${scope}.${kind}.json`,
    ), request),
  ]);
  return decodeCatalogSearchArtifactResource(
    version,
    scope,
    kind,
    bytes,
    loadedManifest,
  );
}
