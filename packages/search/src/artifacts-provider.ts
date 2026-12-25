import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';

import { recordFailureRun } from '@daoyuan/effect-kit/failure-run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import type { CatalogSearchEngine, SearchHit } from '@daoyuan/search/ranking';
import {
  CATALOG_SEARCH_FORMAT,
  isCurrentCatalogSearchFormat,
  validateSearchDocumentClosure,
  searchShardPrefixes,
  searchShardName,
  type CatalogSearchManifest,
  type CatalogSearchOutcome,
} from '@daoyuan/search/contracts';
import {
  decodeCatalogSearchManifestResource,
  searchShardBits,
  decodeCatalogSearchArtifactResource,
  type CatalogSearchArtifactKind,
  type CatalogSearchArtifactResource,
  type SearchArtifactPolicy,
} from '@daoyuan/search/resource';
import {
  createFallbackSearchProvider,
  runSearch,
  SearchResourceUnavailableError,
  searchStep,
  searchUnavailable,
  sharedSearchLoad,
  type SearchProvider,
} from '@daoyuan/search/provider';
import {
  createOramaSearchProvider,
  restoreOramaSnapshot,
} from '@daoyuan/search/orama';
import {
  createSubstringSearchProviderOf,
  matchCatalogSearchDocumentsSubstring,
} from '@daoyuan/search/substring';

export type ArtifactSearchProvider = SearchProvider<string, CatalogSearchEngine>;

/** Artifact identity follows immutable content revisions; build timestamps remain wire metadata. */
export type SearchArtifactIdentity<Version extends string = string, Scope extends string = string> = Readonly<{
  sourceVersion: Version;
  scope: Scope;
}>;

/** The provider receives resources already decoded at the owning storage or HTTP boundary. */
type VerifiedSearchArtifacts = Readonly<{
  loadManifest(): Promise<CatalogSearchManifest>;
  loadArtifact(kind: CatalogSearchArtifactKind, manifest: CatalogSearchManifest, scope: string): Promise<CatalogSearchArtifactResource>;
}>;

/** Admit bytes received across a boundary using the same decoder as the server loaders. */
export function decodeSearchArtifactResources(
  identity: SearchArtifactIdentity,
  policy: SearchArtifactPolicy,
  readBytes: (kind: 'manifest' | CatalogSearchArtifactKind, scope: string) => Promise<unknown>,
): VerifiedSearchArtifacts {
  return {
    loadManifest: () => runPromise(Effect.gen(function* () {
      const bytes = yield* portStep(() => readBytes('manifest', identity.scope));
      return (yield* decodeCatalogSearchManifestResource(identity.sourceVersion, null, bytes, policy)).manifest;
    })),
    loadArtifact: (kind, manifest, scope) => runPromise(Effect.gen(function* () {
      const bytes = yield* portStep(() => readBytes(kind, scope));
      return yield* decodeCatalogSearchArtifactResource(identity.sourceVersion, scope, kind, bytes, manifest, policy);
    })),
  };
}

function assertFormat(admitted: boolean, message: string): Effect.Effect<void, SearchResourceUnavailableError> {
  return admitted ? Effect.void : Effect.fail(new SearchResourceUnavailableError('provider-failed', message));
}

type ArtifactSearchProviderOptions = Readonly<{
  identity: SearchArtifactIdentity;
  expectedKeys: readonly string[];
  revision: `sha256:${string}`;
  resources: VerifiedSearchArtifacts;
  policy: SearchArtifactPolicy;
  /** Hears why a scope is searched by substring instead of its index, once per loaded provider. */
  onDegrade?(error: unknown): void;
  /** Hears that a load failed, so a cache can drop the provider. */
  forget?(): void;
}>;

/**
 * A provider that loads its resources on the first search. The loads belong to
 * whoever starts them, so a server request shares it only once it has settled.
 */
export function createArtifactSearchProvider({
  identity,
  expectedKeys: expectedKeysInput,
  revision,
  resources,
  policy,
  onDegrade,
  forget,
}: ArtifactSearchProviderOptions): ArtifactSearchProvider {
  const expectedKeys = new Set(expectedKeysInput);
  if (expectedKeys.size !== expectedKeysInput.length) {
    throw new TypeError('Catalog search expected keys must be unique');
  }
  const ensureManifest = sharedSearchLoad(() => Effect.gen(function* () {
    const manifest = yield* portStep(() => resources.loadManifest());
    if (manifest.data.sourceVersion !== identity.sourceVersion || manifest.data.searchRevision !== revision) {
      return yield* Effect.fail(new SearchResourceUnavailableError('provider-failed', 'Catalog search manifest revision mismatch'));
    }
    return manifest;
  }), forget);
  function leaf(scope: string, keys: ReadonlySet<string>): ArtifactSearchProvider {
    return createArtifactLeaf(scope, keys, ensureManifest, resources, policy, forget, onDegrade);
  }
  return policy.documentScope ? createPartitionedProvider(() => Effect.gen(function* () {
    const manifest = yield* Fiber.join(ensureManifest());
    const parts = searchShardPrefixes(identity.scope, Object.keys(manifest.data.scopes));
    if (parts.length === 0) return yield* Effect.fail(new SearchResourceUnavailableError('provider-failed', 'Missing search scope'));
    if (parts.length === 1 && parts[0] === '') return [leaf(identity.scope, expectedKeys)];
    const buckets = new Map(parts.map((prefix) => [prefix, new Set<string>()]));
    const depth = Math.max(...parts.map((part) => part.length));
    yield* Effect.forEach(expectedKeysInput, (key) => Effect.gen(function* () {
      const bits = yield* searchShardBits(key, depth);
      for (let length = 1; length <= depth; length++) {
        const bucket = buckets.get(bits.slice(0, length));
        if (bucket) {
          bucket.add(key);
          return;
        }
      }
      return yield* Effect.fail(new TypeError('A search key has no published shard'));
    }), { concurrency: 'unbounded', discard: true });
    return Array.from(buckets, ([prefix, keys]) => leaf(searchShardName(identity.scope, prefix), keys));
  }), forget) : leaf(identity.scope, expectedKeys);
}

/** A cached provider, usable again only for the document keys it was verified against. */
export type CachedArtifactSearchProvider = Readonly<{ provider: ArtifactSearchProvider; keys: ReadonlySet<string> }>;

export function artifactSearchCacheKey(identity: SearchArtifactIdentity, revision: `sha256:${string}`): string {
  return `${identity.sourceVersion}:${revision}:${identity.scope}`;
}

export function answersExpectedKeys(cached: CachedArtifactSearchProvider, expectedKeys: readonly string[]): boolean {
  return cached.keys.size === expectedKeys.length && expectedKeys.every((key) => cached.keys.has(key));
}

const browserProviders = new Map<string, CachedArtifactSearchProvider>();

/** The page's one provider of these resources, its loads in flight included. */
export function getArtifactSearchProvider(options: Omit<ArtifactSearchProviderOptions, 'forget'>): ArtifactSearchProvider {
  const cacheKey = artifactSearchCacheKey(options.identity, options.revision);
  const cached = browserProviders.get(cacheKey);
  if (cached && answersExpectedKeys(cached, options.expectedKeys)) return cached.provider;
  const provider = createArtifactSearchProvider({
    ...options,
    forget: () => {
      if (browserProviders.get(cacheKey)?.provider === provider) browserProviders.delete(cacheKey);
    },
  });
  browserProviders.set(cacheKey, { provider, keys: new Set(options.expectedKeys) });
  return provider;
}

/** Keep one query lifecycle across shards. Each leaf owns its verified Orama/substring fallback. */
function createPartitionedProvider(
  load: () => Effect.Effect<ArtifactSearchProvider[], unknown>,
  forget: (() => void) | undefined,
): ArtifactSearchProvider {
  const leaves = sharedSearchLoad(load, forget);
  return {
    preload() {
      // Warm the first shard; a full query loads the remainder with bounded concurrency.
      // A rejected load is forgotten, and the search that needs it loads again and returns its failure as an outcome.
      const loading = leaves();
      loading.addObserver((exit) => {
        if (Exit.isSuccess(exit)) exit.value[0]?.preload();
      });
    },
    search(query, signal, options) {
      return runSearch(Effect.gen(function* (): Effect.fn.Return<CatalogSearchOutcome, unknown> {
        const providers = yield* Fiber.join(leaves()).pipe(Effect.result);
        if (providers._tag === 'Failure') return searchUnavailable(providers.failure);
        // One shard answers as itself, its failure included.
        if (providers.success.length === 1) return yield* searchStep(providers.success[0]!, query, options);
        return yield* searchShards(providers.success, query, options).pipe(Effect.catch((error) => Effect.succeed(searchUnavailable(error))));
      }), signal);
    },
  };
}

function searchShards(
  providers: readonly ArtifactSearchProvider[],
  query: string,
  options: Parameters<ArtifactSearchProvider['search']>[2],
): Effect.Effect<CatalogSearchOutcome, unknown> {
  return Effect.gen(function* () {
    const hits: SearchHit<string, CatalogSearchEngine>[] = [];
    let provider: CatalogSearchEngine = 'orama';
    const failures: unknown[] = [];
    for (let offset = 0; offset < providers.length; offset += 2) {
      const results = yield* Effect.forEach(
        providers.slice(offset, offset + 2),
        (part) => searchStep(part, query, options),
        { concurrency: 'unbounded' },
      );
      for (const result of results) {
        if (result.status === 'unavailable') {
          // A later leaf may still establish that the whole catalog has expired.
          if (result.reason === 'stale-resource') return result;
          failures.push(result.error);
          continue;
        }
        if (result.provider === 'substring') provider = 'substring';
        // BM25 is shard-local. The list's stable source order breaks ties within a tier.
        for (const hit of result.hits) hits.push({ ...hit, score: 0 });
      }
    }
    if (failures.length > 0) {
      const [error, ...related] = failures;
      recordFailureRun(error, { kind: 'failure', related });
      return searchUnavailable(error);
    }
    return { status: 'success', provider, hits };
  });
}

function createArtifactLeaf(
  scope: string,
  expectedKeys: ReadonlySet<string>,
  ensureManifest: () => Fiber.Fiber<CatalogSearchManifest, unknown>,
  resources: VerifiedSearchArtifacts,
  policy: SearchArtifactPolicy,
  forget: (() => void) | undefined,
  onDegrade: ((error: unknown) => void) | undefined,
): ArtifactSearchProvider {
  const primary = createOramaSearchProvider({
    provider: 'orama',
    documentCount: expectedKeys.size,
    matchDocuments: matchCatalogSearchDocumentsSubstring,
    loadIndex: () => Effect.gen(function* () {
      const manifest = yield* Fiber.join(ensureManifest());
      yield* assertFormat(isCurrentCatalogSearchFormat(manifest.data.format), 'Catalog Orama format mismatch');
      const descriptor = manifest.data.scopes[scope];
      if (!descriptor) return yield* Effect.fail(new SearchResourceUnavailableError('provider-failed', 'Catalog search scope is missing from its manifest'));
      if (descriptor.documentCount !== expectedKeys.size) {
        return yield* Effect.fail(new SearchResourceUnavailableError(
          'provider-failed',
          'Catalog search document count mismatch',
        ));
      }
      // The bytes match the manifest's hash, and the build proved they restore to
      // its admitted documents; restore checks only count, hit identity and key closure.
      const resource = yield* portStep(() => resources.loadArtifact('orama', manifest, scope));
      if (resource.kind !== 'orama') return yield* Effect.fail(new SearchResourceUnavailableError('provider-failed', 'Catalog search artifact kind mismatch'));
      return yield* restoreOramaSnapshot({
        snapshot: resource.value,
        documentCount: descriptor.documentCount,
        validateDocuments: (documents) => policy.validateDocumentKeys(
          scope,
          documents,
          expectedKeys,
        ),
      });
    }),
  });
  const ensureLegacy = sharedSearchLoad(() => Effect.gen(function* () {
    const manifest = yield* Fiber.join(ensureManifest());
    yield* assertFormat(
      manifest.data.format.documentSchemaVersion === CATALOG_SEARCH_FORMAT.documentSchemaVersion,
      'Catalog search document format mismatch',
    );
    if (!manifest.data.scopes[scope]) return yield* Effect.fail(new SearchResourceUnavailableError('provider-failed', 'Catalog search scope is missing from its manifest'));
    const resource = yield* portStep(() => resources.loadArtifact('legacy', manifest, scope));
    if (resource.kind !== 'legacy') return yield* Effect.fail(new SearchResourceUnavailableError('provider-failed', 'Catalog search artifact kind mismatch'));
    const documents = resource.value.data.documents;
    yield* Effect.try({ try: () => validateSearchDocumentClosure(documents, expectedKeys), catch: (cause) => cause });
    return documents;
  }), forget);
  const fallback = createSubstringSearchProviderOf({
    provider: 'substring',
    search: (query, options) => Fiber.join(ensureLegacy()).pipe(
      Effect.map((documents) => matchCatalogSearchDocumentsSubstring(documents, query, options)),
    ),
  });
  return createFallbackSearchProvider({ primary, fallback, onDegrade });
}

export function resetArtifactSearchProvider(identity: SearchArtifactIdentity, revision: `sha256:${string}`): void {
  browserProviders.delete(artifactSearchCacheKey(identity, revision));
}
