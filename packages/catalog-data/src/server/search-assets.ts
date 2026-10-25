import 'server-only';

import type {
  CatalogSearchArtifactKind,
  CatalogSearchManifest,
  CatalogSearchResource,
  CatalogSearchScope,
} from '@daoyuan/content/search';
import type { ConcreteVersionKey } from '@daoyuan/content/versioning';

/** Where this deployment stores the published catalog search manifest and artifacts. */
export type CatalogSearchAssets = Readonly<{
  loadManifest(version: ConcreteVersionKey, request?: Request): Promise<Readonly<{
    manifest: CatalogSearchManifest;
    resource: CatalogSearchResource;
  }>>;
  loadArtifact(
    version: ConcreteVersionKey,
    scope: CatalogSearchScope,
    kind: CatalogSearchArtifactKind,
    request?: Request,
    manifest?: CatalogSearchManifest,
  ): Promise<CatalogSearchResource>;
}>;
