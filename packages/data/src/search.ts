import type { ConcreteVersionKey } from '@daoyuan/content/versioning';
import {
  catalogSearchArtifactPolicy,
  type CatalogSearchScope,
} from '@daoyuan/content/search';
import {
  getArtifactSearchProvider,
  type ArtifactSearchProvider,
  type SearchArtifactIdentity,
} from '@daoyuan/search/artifacts-provider';
import {
  decodeCatalogSearchArtifactResource as decodeArtifactResource,
  decodeCatalogSearchManifestResource as decodeManifestResource,
  type CatalogSearchArtifactKind,
  type CatalogSearchArtifactResource,
} from '@daoyuan/search/resource';
import type { CatalogSearchManifest } from '@daoyuan/search/contracts';

export type CatalogSearchIdentity = SearchArtifactIdentity<ConcreteVersionKey, CatalogSearchScope>;

/** Project data admission applies equally to generated files and deployed resource readers. */
export function decodeCatalogSearchManifestResource(
  version: ConcreteVersionKey,
  revision: `sha256:${string}`,
  input: unknown,
) {
  return decodeManifestResource(version, revision, input, catalogSearchArtifactPolicy);
}

export function decodeCatalogSearchArtifactResource(
  version: ConcreteVersionKey,
  scope: CatalogSearchScope,
  kind: CatalogSearchArtifactKind,
  input: unknown,
  manifest: CatalogSearchManifest,
) {
  return decodeArtifactResource(version, scope, kind, input, manifest, catalogSearchArtifactPolicy);
}

/** Published resources and their verified identities, supplied by the deployment's reader. */
export type CatalogSearchAssets = Readonly<{
  /** The search revision these resources carry for a version; it names their manifest. */
  loadSearchRevision(version: ConcreteVersionKey, request?: Request): Promise<`sha256:${string}`>;
  loadManifest(version: ConcreteVersionKey, request?: Request): ReturnType<typeof decodeCatalogSearchManifestResource>;
  loadArtifact(
    version: ConcreteVersionKey,
    scope: CatalogSearchScope,
    kind: CatalogSearchArtifactKind,
    request?: Request,
    manifest?: CatalogSearchManifest,
  ): Promise<CatalogSearchArtifactResource>;
}>;

export async function getServerCatalogSearchProvider(
  assets: CatalogSearchAssets,
  identity: CatalogSearchIdentity,
  expectedKeys: readonly string[],
  request?: Request,
): Promise<ArtifactSearchProvider> {
  const { sourceVersion, scope } = identity;
  return getArtifactSearchProvider({
    cacheNamespace: 'server', identity, expectedKeys,
    revision: await assets.loadSearchRevision(sourceVersion, request),
    policy: catalogSearchArtifactPolicy,
    resources: {
      loadManifest: async () => (await assets.loadManifest(sourceVersion, request)).manifest,
      loadArtifact: (kind, manifest) => assets.loadArtifact(sourceVersion, scope, kind, request, manifest),
    },
  });
}
