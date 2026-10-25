import 'server-only';

import {
  loadCatalogSearchArtifact as loadNodeCatalogSearchArtifact,
  loadCatalogSearchManifest as loadNodeCatalogSearchManifest,
} from '@daoyuan/catalog-data/server';
import type {
  CatalogSearchArtifactKind,
  CatalogSearchManifest,
  CatalogSearchScope,
} from '@daoyuan/catalog/search';
import type { ConcreteVersionKey } from '@daoyuan/catalog/versioning';

export {
  rejectDirectCatalogSearchAssetRequest,
} from '../catalog-search-assets';

export async function loadCatalogSearchManifest(
  version: ConcreteVersionKey,
  _request?: Request,
) {
  return loadNodeCatalogSearchManifest(version);
}

export async function loadCatalogSearchArtifact(
  version: ConcreteVersionKey,
  scope: CatalogSearchScope,
  kind: CatalogSearchArtifactKind,
  _request?: Request,
  _manifest?: CatalogSearchManifest,
) {
  return loadNodeCatalogSearchArtifact(version, scope, kind);
}
