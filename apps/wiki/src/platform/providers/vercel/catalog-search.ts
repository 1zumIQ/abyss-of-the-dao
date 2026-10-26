import 'server-only';

import {
  loadCatalogSearchArtifact as loadNodeCatalogSearchArtifact,
  loadCatalogSearchManifest as loadNodeCatalogSearchManifest,
} from '@daoyuan/data/server';
import type { CatalogSearchArtifactKind } from '@daoyuan/search/resource';
import type { CatalogSearchManifest } from '@daoyuan/search/contracts';
import type { CatalogSearchScope } from '@daoyuan/content/search';
import type { ConcreteVersionKey } from '@daoyuan/content/versioning';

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
  manifest?: CatalogSearchManifest,
) {
  return loadNodeCatalogSearchArtifact(version, scope, kind, manifest);
}
