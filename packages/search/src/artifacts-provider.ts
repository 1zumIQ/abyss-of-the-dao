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
  type CatalogSearchArtifactIdentity,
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
  readBytes: (kind: 'manifest' | CatalogSearchArtifactKind, scope: string, artifact?: CatalogSearchArtifactIdentity) => Promise<unknown>,
): VerifiedSearchArtifacts {
  return {
    loadManifest: () => runPromise(Effect.gen(function* () {
      const bytes = yield* portStep(() => readBytes('manifest', identity.scope));
      return (yield* decodeCatalogSearchManifestResource(identity.sourceVersion, null, bytes, policy)).manifest;
    })),
    loadArtifact: (kind, manifest, scope) => runPromise(Effect.gen(function* () {
      const bytes = yield* portStep(() => readBytes(kind, scope, manifest.data.scopes[scope]!.artifacts[kind]));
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

function manifestLoader({ identity, revision, resources }: ArtifactSearchProviderOptions, forget?: () => void) {
  return sharedSearchLoad(() => Effect.gen(function* () {
    const manifest = yield* portStep(() => resources.loadManifest());
    if (manifest.data.sourceVersion !== identity.sourceVersion || manifest.data.searchRevision !== revision) {
      return yield* Effect.fail(new SearchResourceUnavailableError('provider-failed', 'Catalog search manifest revision mismatch'));
    }
    return manifest;
  }), forget);
}

type ManifestLoader = ReturnType<typeof manifestLoader>;
type ProviderOptions = ArtifactSearchProviderOptions & {
  ensureManifest: ManifestLoader;
  track<A>(load: Effect.Effect<A, unknown>): Effect.Effect<A, unknown>;
};

/**
 * A provider that loads its resources on the first search. The loads belong to
 * whoever starts them, so a server request shares it only once it has settled.
 */
export function createArtifactSearchProvider(options: ArtifactSearchProviderOptions): ArtifactSearchProvider {
  return createProvider({
    ...options,
    ensureManifest: manifestLoader(options, options.forget),
    track: (load) => load,
  }).provider;
}

function createProvider(options: ProviderOptions): CachedArtifactSearchProvider {
  const { identity, expectedKeys: expectedKeysInput, policy, forget, ensureManifest, track } = options;
  const expectedKeys = new Set(expectedKeysInput);
  if (expectedKeys.size !== expectedKeysInput.length) {
    throw new TypeError('Catalog search expected keys must be unique');
  }
  const provider = policy.documentScope ? createPartitionedProvider(() => track(Effect.gen(function* () {
    const manifest = yield* Fiber.join(ensureManifest());
    const parts = searchShardPrefixes(identity.scope, Object.keys(manifest.data.scopes));
    if (parts.length === 0) return yield* Effect.fail(new SearchResourceUnavailableError('provider-failed', 'Missing search scope'));
    if (parts.length === 1 && parts[0] === '') return [createArtifactLeaf(identity.scope, expectedKeys, options)];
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
    return Array.from(buckets, ([prefix, keys]) => createArtifactLeaf(searchShardName(identity.scope, prefix), keys, options));
  })), forget) : createArtifactLeaf(identity.scope, expectedKeys, options);
  return { provider, keys: expectedKeys };
}

/** A cached provider, usable again only for the document keys it was verified against. */
export type CachedArtifactSearchProvider = Readonly<{ provider: ArtifactSearchProvider; keys: ReadonlySet<string> }>;

function revisionKey(identity: SearchArtifactIdentity, revision: `sha256:${string}`): string {
  return `${identity.sourceVersion}:${revision}`;
}

export function artifactSearchCacheKey(identity: SearchArtifactIdentity, revision: `sha256:${string}`): string {
  return `${revisionKey(identity, revision)}:${identity.scope}`;
}

export function answersExpectedKeys(cached: CachedArtifactSearchProvider, expectedKeys: readonly string[]): boolean {
  return cached.keys.size === expectedKeys.length && expectedKeys.every((key) => cached.keys.has(key));
}

// A version's three restored indexes retain about 19 MiB in Chromium. Keep
// the last three scopes, including a whole version when browsed together.
const BROWSER_PROVIDER_LIMIT = 3;
type BrowserProvider = CachedArtifactSearchProvider & {
  manifestKey: string;
  ensureManifest: ManifestLoader;
  loading: number;
};
const browserProviders = new Map<string, BrowserProvider>();

// A changed Dataset can still publish the same search. Retrying an expired
// URL must leave the replacement token's provider and manifest alone.
function browserSearchKeys(identity: SearchArtifactIdentity, revision: `sha256:${string}`, token: string) {
  const manifestKey = `${revisionKey(identity, revision)}:${token}`;
  return { manifestKey, cacheKey: `${manifestKey}:${identity.scope}` };
}

function trimBrowserProviders() {
  if (browserProviders.size <= BROWSER_PROVIDER_LIMIT) return;
  const settled: string[] = [];
  for (const [key, entry] of browserProviders) {
    if (entry.loading === 0) settled.push(key);
  }
  for (const key of settled.slice(0, -BROWSER_PROVIDER_LIMIT)) browserProviders.delete(key);
}

// The manifest belongs to the revision, while each scope must still prove
// its own document closure. Keep no separate cache after the last scope leaves.
function browserManifest(key: string, options: ArtifactSearchProviderOptions): ManifestLoader {
  for (const entry of browserProviders.values()) {
    if (entry.manifestKey === key) return entry.ensureManifest;
  }
  const load = manifestLoader(options, () => {
    for (const [cacheKey, entry] of browserProviders) {
      if (entry.ensureManifest === load) browserProviders.delete(cacheKey);
    }
  });
  return load;
}

/** The page's one provider of these resources, its loads in flight included. */
export function getArtifactSearchProvider(
  options: Omit<ArtifactSearchProviderOptions, 'forget'> & { token: string },
): ArtifactSearchProvider {
  const { cacheKey, manifestKey } = browserSearchKeys(options.identity, options.revision, options.token);
  const cached = browserProviders.get(cacheKey);
  if (cached) {
    browserProviders.delete(cacheKey);
    if (answersExpectedKeys(cached, options.expectedKeys)) {
      browserProviders.set(cacheKey, cached);
      return cached.provider;
    }
  }
  const ensureManifest = browserManifest(manifestKey, options);
  const scoped = createProvider({
    ...options,
    ensureManifest,
    track: (load) => Effect.suspend(() => {
      entry.loading++;
      return Effect.ensuring(load, Effect.sync(() => {
        entry.loading--;
        trimBrowserProviders();
      }));
    }),
    forget: () => {
      if (browserProviders.get(cacheKey) === entry) browserProviders.delete(cacheKey);
    },
  });
  const entry: BrowserProvider = { ...scoped, manifestKey, ensureManifest, loading: 0 };
  browserProviders.set(cacheKey, entry);
  trimBrowserProviders();
  return entry.provider;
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
  { ensureManifest, resources, policy, forget, onDegrade, track }: ProviderOptions,
): ArtifactSearchProvider {
  const primary = createOramaSearchProvider({
    provider: 'orama',
    documentCount: expectedKeys.size,
    matchDocuments: matchCatalogSearchDocumentsSubstring,
    loadIndex: () => track(Effect.gen(function* () {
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
    })),
  });
  const ensureLegacy = sharedSearchLoad(() => track(Effect.gen(function* () {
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
  })), forget);
  const fallback = createSubstringSearchProviderOf({
    provider: 'substring',
    search: (query, options) => Fiber.join(ensureLegacy()).pipe(
      Effect.map((documents) => matchCatalogSearchDocumentsSubstring(documents, query, options)),
    ),
  });
  return createFallbackSearchProvider({ primary, fallback, onDegrade });
}

export function resetArtifactSearchProvider(identity: SearchArtifactIdentity, revision: `sha256:${string}`, token: string): void {
  browserProviders.delete(browserSearchKeys(identity, revision, token).cacheKey);
}
