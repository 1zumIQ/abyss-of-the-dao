import * as Effect from 'effect/Effect';

import type { ConcreteVersionKey } from '@daoyuan/content/versioning';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import type { CatalogSearchScope } from '@daoyuan/content/search/keys';
import { catalogSearchArtifactPolicy } from '@daoyuan/content/search';
import {
  answersExpectedKeys,
  artifactSearchCacheKey,
  createArtifactSearchProvider,
  type ArtifactSearchProvider,
  type CachedArtifactSearchProvider,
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

/** One version's two knowledge scopes, whose restored v57 indexes retain 33 MB of the 128 MB isolate. */
const SETTLED_PROVIDER_LIMIT = 2;

/**
 * Providers whose loads have all settled, least recently used first. A load
 * belongs to the request that started it and never settles once that request
 * is gone, so another request must not join it.
 */
const settledProviders = new Map<string, CachedArtifactSearchProvider>();

/** A provider for this request, restored from the isolate's settled ones when it can be. */
export function getServerCatalogSearchProvider(
  assets: CatalogSearchAssets,
  identity: CatalogSearchIdentity,
  expectedKeys: readonly string[],
  request?: Request,
  onDegrade?: (error: unknown) => void,
): Promise<Pick<ArtifactSearchProvider, 'search'>> {
  const { sourceVersion, scope } = identity;
  return runPromise(portStep(() => assets.loadSearchRevision(sourceVersion, request)).pipe(
    Effect.map((revision): Pick<ArtifactSearchProvider, 'search'> => {
      const cacheKey = artifactSearchCacheKey(identity, revision);
      const settled = settledProviders.get(cacheKey);
      const entry = settled && answersExpectedKeys(settled, expectedKeys) ? settled : {
        keys: new Set(expectedKeys),
        provider: createArtifactSearchProvider({
          identity,
          expectedKeys,
          revision,
          policy: catalogSearchArtifactPolicy,
          ...(onDegrade === undefined ? {} : { onDegrade }),
          resources: {
            loadManifest: () => runPromise(portStep(() => assets.loadManifest(sourceVersion, request)).pipe(
              Effect.map(({ manifest }) => manifest),
            )),
            loadArtifact: (kind, manifest) => assets.loadArtifact(sourceVersion, scope, kind, request, manifest),
          },
        }),
      };
      return {
        search: (query, signal, options) => runPromise(Effect.gen(function* () {
          // An index that fails makes even a settled provider load its documents,
          // so it leaves the map for a search and returns when one succeeds.
          settledProviders.delete(cacheKey);
          const outcome = yield* portStep(() => entry.provider.search(query, signal, options));
          if (outcome.status === 'success') {
            settledProviders.set(cacheKey, entry);
            if (settledProviders.size > SETTLED_PROVIDER_LIMIT) {
              settledProviders.delete(settledProviders.keys().next().value!);
            }
          }
          return outcome;
        })),
      };
    }),
  ));
}
