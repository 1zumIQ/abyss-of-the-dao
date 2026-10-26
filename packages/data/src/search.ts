import type { ConcreteVersionKey } from '@daoyuan/content/versioning';
import {
  catalogSearchArtifactPolicy,
  type CatalogSearchScope,
} from '@daoyuan/content/search';
import { catalogSearchRevisions } from '@daoyuan/data/search-metadata';
import {
  getArtifactSearchProvider,
  resetArtifactSearchProvider,
  type ArtifactSearchProvider,
  type SearchArtifactIdentity,
  type SearchArtifactResourceReader,
} from '@daoyuan/search/artifacts-provider';
import {
  decodeCatalogSearchArtifactResource as decodeArtifactResource,
  decodeCatalogSearchManifestResource as decodeManifestResource,
  type CatalogSearchArtifactKind,
  type CatalogSearchResource,
} from '@daoyuan/search/resource';
import type { CatalogSearchManifest } from '@daoyuan/search/contracts';

export type CatalogSearchIdentity = SearchArtifactIdentity<ConcreteVersionKey, CatalogSearchScope>;
export type CatalogSearchResourceReader = SearchArtifactResourceReader<ConcreteVersionKey, CatalogSearchScope>;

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
  loadManifest(version: ConcreteVersionKey, request?: Request): ReturnType<typeof decodeCatalogSearchManifestResource>;
  loadArtifact(
    version: ConcreteVersionKey,
    scope: CatalogSearchScope,
    kind: CatalogSearchArtifactKind,
    request?: Request,
    manifest?: CatalogSearchManifest,
  ): Promise<CatalogSearchResource>;
}>;

/** Bind project revisions and content admission to the shared index implementation. */
export function getCatalogSearchProvider(options: Readonly<{
  cacheNamespace: 'browser' | 'server';
  identity: CatalogSearchIdentity;
  expectedKeys: readonly string[];
  readResource: CatalogSearchResourceReader;
}>): ArtifactSearchProvider {
  return getArtifactSearchProvider({
    ...options,
    revision: catalogSearchRevisions[options.identity.sourceVersion],
    policy: catalogSearchArtifactPolicy,
  });
}

export function resetCatalogSearchProvider(cacheNamespace: 'browser' | 'server', identity: CatalogSearchIdentity): void {
  resetArtifactSearchProvider(cacheNamespace, identity, catalogSearchRevisions[identity.sourceVersion]);
}

export function getServerCatalogSearchProvider(
  assets: CatalogSearchAssets,
  identity: CatalogSearchIdentity,
  expectedKeys: readonly string[],
  request?: Request,
): ArtifactSearchProvider {
  return getCatalogSearchProvider({
    cacheNamespace: 'server', identity, expectedKeys,
    readResource: async (target, manifest) => target.kind === 'manifest'
      ? (await assets.loadManifest(target.version, request)).resource.bytes
      : (await assets.loadArtifact(target.version, target.scope, target.artifact, request, manifest)).bytes,
  });
}
