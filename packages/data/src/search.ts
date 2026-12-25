import * as Effect from 'effect/Effect';

import type { ConcreteVersionKey } from '@daoyuan/content/versioning';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import type { CatalogSearchScope } from '@daoyuan/content/search/keys';
import { catalogSearchArtifactPolicy } from '@daoyuan/content/search';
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
  loadManifest(
    version: ConcreteVersionKey,
    request?: Request,
  ): Promise<Effect.Success<ReturnType<typeof decodeCatalogSearchManifestResource>>>;
  loadArtifact(
    version: ConcreteVersionKey,
    scope: CatalogSearchScope,
    kind: CatalogSearchArtifactKind,
    request?: Request,
    manifest?: CatalogSearchManifest,
  ): Promise<CatalogSearchArtifactResource>;
}>;

export function getServerCatalogSearchProvider(
  assets: CatalogSearchAssets,
  identity: CatalogSearchIdentity,
  expectedKeys: readonly string[],
  request?: Request,
  onDegrade?: (error: unknown) => void,
): Promise<ArtifactSearchProvider> {
  const { sourceVersion, scope } = identity;
  return runPromise(portStep(() => assets.loadSearchRevision(sourceVersion, request)).pipe(
    Effect.map((revision) => getArtifactSearchProvider({
      cacheNamespace: 'server', identity, expectedKeys,
      revision,
      policy: catalogSearchArtifactPolicy,
      ...(onDegrade === undefined ? {} : { onDegrade }),
      resources: {
        loadManifest: () => runPromise(portStep(() => assets.loadManifest(sourceVersion, request)).pipe(
          Effect.map(({ manifest }) => manifest),
        )),
        loadArtifact: (kind, manifest) => assets.loadArtifact(sourceVersion, scope, kind, request, manifest),
      },
    })),
  ));
}
