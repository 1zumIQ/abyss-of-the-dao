import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import type { SearchHit } from '@daoyuan/search/ranking';
import {
  CATALOG_SEARCH_FORMAT,
  CATALOG_SEARCH_MATCH_TIER,
  validateSearchDocumentClosure,
  searchShardPrefixes,
  searchShardName,
  type CatalogSearchManifest,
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
  searchUnavailableReason,
  sharedSearchLoad,
  type SearchOutcome,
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

export type ArtifactSearchProvider = SearchProvider<
  string,
  'orama' | 'substring'
>;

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

function assertOramaFormat(manifest: CatalogSearchManifest): Effect.Effect<void, SearchResourceUnavailableError> {
  const actual = manifest.data.format;
  if (
    actual.engineVersion !== CATALOG_SEARCH_FORMAT.engineVersion
    || actual.persistenceFormatVersion
      !== CATALOG_SEARCH_FORMAT.persistenceFormatVersion
    || actual.oramaSchemaFingerprint
      !== CATALOG_SEARCH_FORMAT.oramaSchemaFingerprint
    || actual.tokenizerFingerprint !== CATALOG_SEARCH_FORMAT.tokenizerFingerprint
    || actual.rankingFingerprint !== CATALOG_SEARCH_FORMAT.rankingFingerprint
  ) {
    return Effect.fail(new SearchResourceUnavailableError(
      'provider-failed',
      'Catalog Orama format mismatch',
    ));
  }
  return Effect.void;
}

function assertDocumentFormat(manifest: CatalogSearchManifest): Effect.Effect<void, SearchResourceUnavailableError> {
  if (
    manifest.data.format.documentSchemaVersion
    !== CATALOG_SEARCH_FORMAT.documentSchemaVersion
  ) {
    return Effect.fail(new SearchResourceUnavailableError(
      'provider-failed',
      'Catalog search document format mismatch',
    ));
  }
  return Effect.void;
}

function providerCacheKey(
  namespace: string,
  identity: SearchArtifactIdentity,
  revision: `sha256:${string}`,
): string {
  return `${namespace}:${identity.sourceVersion}:${revision}:${identity.scope}`;
}

const providerCache = new Map<string, { provider: ArtifactSearchProvider; keys: ReadonlySet<string> }>();

export function getArtifactSearchProvider({
  cacheNamespace,
  identity,
  expectedKeys: expectedKeysInput,
  revision,
  resources,
  policy,
}: Readonly<{
  cacheNamespace: 'browser' | 'server';
  identity: SearchArtifactIdentity;
  expectedKeys: readonly string[];
  revision: `sha256:${string}`;
  resources: VerifiedSearchArtifacts;
  policy: SearchArtifactPolicy;
}>): ArtifactSearchProvider {
  const cacheKey = providerCacheKey(cacheNamespace, identity, revision);
  const expectedKeys = new Set(expectedKeysInput);
  if (expectedKeys.size !== expectedKeysInput.length) {
    throw new TypeError('Catalog search expected keys must be unique');
  }
  const cached = providerCache.get(cacheKey);
  if (cached?.keys.size === expectedKeys.size && expectedKeysInput.every((key) => cached.keys.has(key))) {
    return cached.provider;
  }
  const forget = () => {
    if (providerCache.get(cacheKey)?.provider === provider) providerCache.delete(cacheKey);
  };
  const ensureManifest = sharedSearchLoad(() => Effect.gen(function* () {
    const manifest = yield* portStep(() => resources.loadManifest());
    if (manifest.data.sourceVersion !== identity.sourceVersion || manifest.data.searchRevision !== revision) {
      return yield* Effect.fail(new SearchResourceUnavailableError('provider-failed', 'Catalog search manifest revision mismatch'));
    }
    return manifest;
  }), forget);
  function leaf(scope: string, keys: ReadonlySet<string>): ArtifactSearchProvider {
    return createArtifactLeaf(scope, keys, ensureManifest, resources, policy, forget);
  }
  const provider = policy.documentScope ? createPartitionedProvider(() => Effect.gen(function* () {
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
  providerCache.set(cacheKey, { provider, keys: expectedKeys });
  return provider;
}

/** Keep one query lifecycle across shards. Each leaf owns its verified Orama/substring fallback. */
function createPartitionedProvider(
  load: () => Effect.Effect<ArtifactSearchProvider[], unknown>,
  forget: () => void,
): ArtifactSearchProvider {
  const leaves = sharedSearchLoad(load, forget);
  type Outcome = SearchOutcome<string, 'orama' | 'substring'>;
  const unavailable = (error: unknown): Effect.Effect<Outcome> => Effect.succeed({
    status: 'unavailable',
    reason: searchUnavailableReason(error),
  });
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
      return runSearch(Effect.gen(function* (): Effect.fn.Return<Outcome, unknown> {
        const providers = yield* Fiber.join(leaves()).pipe(Effect.result);
        if (providers._tag === 'Failure') return yield* unavailable(providers.failure);
        // One shard answers as itself, its failure included.
        if (providers.success.length === 1) return yield* searchStep(providers.success[0]!, query, options);
        return yield* searchShards(providers.success, query, options).pipe(Effect.catch(unavailable));
      }), signal);
    },
  };
}

function searchShards(
  providers: readonly ArtifactSearchProvider[],
  query: string,
  options: Parameters<ArtifactSearchProvider['search']>[2],
): Effect.Effect<SearchOutcome<string, 'orama' | 'substring'>, unknown> {
  return Effect.gen(function* () {
    const hits: SearchHit<string, 'orama' | 'substring'>[] = [];
    let provider: 'orama' | 'substring' = 'orama';
    let failed = false;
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
          failed = true;
          continue;
        }
        if (result.provider === 'substring') provider = 'substring';
        // BM25 is shard-local. The list's stable source order breaks ties within a tier.
        for (const hit of result.hits) hits.push({ ...hit, score: 0 });
      }
    }
    if (failed) return { status: 'unavailable', reason: 'provider-failed' };
    return { status: 'success', provider, hits };
  });
}

function createArtifactLeaf(
  scope: string,
  expectedKeys: ReadonlySet<string>,
  ensureManifest: () => Fiber.Fiber<CatalogSearchManifest, unknown>,
  resources: VerifiedSearchArtifacts,
  policy: SearchArtifactPolicy,
  forget: () => void,
): ArtifactSearchProvider {
  const primary = createOramaSearchProvider({
    provider: 'orama',
    documentCount: expectedKeys.size,
    tiers: CATALOG_SEARCH_MATCH_TIER,
    matchDocuments: matchCatalogSearchDocumentsSubstring,
    loadIndex: () => Effect.gen(function* () {
      const manifest = yield* Fiber.join(ensureManifest());
      yield* assertDocumentFormat(manifest);
      yield* assertOramaFormat(manifest);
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
    yield* assertDocumentFormat(manifest);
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
  return createFallbackSearchProvider({ primary, fallback });
}

export function resetArtifactSearchProvider(
  cacheNamespace: 'browser' | 'server',
  identity: SearchArtifactIdentity,
  revision: `sha256:${string}`,
): void {
  providerCache.delete(providerCacheKey(cacheNamespace, identity, revision));
}
