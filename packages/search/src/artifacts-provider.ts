import type { SearchHit } from '@daoyuan/search/ranking';
import {
  CATALOG_SEARCH_FORMAT,
  CATALOG_SEARCH_MATCH_TIER,
  validateSearchDocumentClosure,
  searchShardPrefixes,
  searchShardName,
  type CatalogSearchManifest,
} from '@daoyuan/search/contracts';
import { matchCatalogSearchDocumentsSubstring } from '@daoyuan/search/substring';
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
  SearchResourceUnavailableError,
  searchUnavailableReason,
  waitForSearchResource,
  throwIfSearchAborted,
  type SearchProvider,
} from '@daoyuan/search/provider';
import {
  createOramaSearchProvider,
  restoreOramaSnapshot,
} from '@daoyuan/search/orama';
import { createSubstringSearchProvider } from '@daoyuan/search/substring';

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
    async loadManifest() {
      return (await decodeCatalogSearchManifestResource(identity.sourceVersion, null, await readBytes('manifest', identity.scope), policy)).manifest;
    },
    async loadArtifact(kind, manifest, scope) {
      return decodeCatalogSearchArtifactResource(identity.sourceVersion, scope, kind, await readBytes(kind, scope), manifest, policy);
    },
  };
}

function assertOramaFormat(manifest: CatalogSearchManifest): void {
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
    throw new SearchResourceUnavailableError(
      'provider-failed',
      'Catalog Orama format mismatch',
    );
  }
}

function assertDocumentFormat(manifest: CatalogSearchManifest): void {
  if (
    manifest.data.format.documentSchemaVersion
    !== CATALOG_SEARCH_FORMAT.documentSchemaVersion
  ) {
    throw new SearchResourceUnavailableError(
      'provider-failed',
      'Catalog search document format mismatch',
    );
  }
}

function providerCacheKey(
  namespace: string,
  identity: SearchArtifactIdentity,
  revision: `sha256:${string}`,
): string {
  return `${namespace}:${identity.sourceVersion}:${revision}:${identity.scope}`;
}

const providerCache = new Map<string, { provider: ArtifactSearchProvider; keys: ReadonlySet<string> }>();

/** Share each resource load across queries. A rejected load can be retried by the same or a new caller. */
function retryableLoad<T>(load: () => Promise<T>, forget: () => void): () => Promise<T> {
  let pending: Promise<T> | undefined;
  return () => pending ??= load().catch((error: unknown) => {
    pending = undefined;
    forget();
    throw error;
  });
}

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
  const ensureManifest = retryableLoad(async () => {
    const manifest = await resources.loadManifest();
    if (manifest.data.sourceVersion !== identity.sourceVersion || manifest.data.searchRevision !== revision) {
      throw new SearchResourceUnavailableError('provider-failed', 'Catalog search manifest revision mismatch');
    }
    return manifest;
  }, forget);
  function leaf(scope: string, keys: ReadonlySet<string>): ArtifactSearchProvider {
    return createArtifactLeaf(scope, keys, ensureManifest, resources, policy, forget);
  }
  const provider = policy.documentScope ? createPartitionedProvider(async () => {
    const manifest = await ensureManifest();
    const parts = searchShardPrefixes(identity.scope, Object.keys(manifest.data.scopes));
    if (parts.length === 0) throw new SearchResourceUnavailableError('provider-failed', 'Missing search scope');
    if (parts.length === 1 && parts[0] === '') return [leaf(identity.scope, expectedKeys)];
    const buckets = new Map(parts.map((prefix) => [prefix, new Set<string>()]));
    const depth = Math.max(...parts.map((part) => part.length));
    await Promise.all(expectedKeysInput.map(async (key) => {
      const bits = await searchShardBits(key, depth);
      for (let length = 1; length <= depth; length++) {
        const bucket = buckets.get(bits.slice(0, length));
        if (bucket) {
          bucket.add(key);
          return;
        }
      }
      throw new TypeError('A search key has no published shard');
    }));
    return Array.from(buckets, ([prefix, keys]) => leaf(searchShardName(identity.scope, prefix), keys));
  }, forget) : leaf(identity.scope, expectedKeys);
  providerCache.set(cacheKey, { provider, keys: expectedKeys });
  return provider;
}

/** Keep one query lifecycle across shards. Each leaf owns its verified Orama/substring fallback. */
function createPartitionedProvider(load: () => Promise<ArtifactSearchProvider[]>, forget: () => void): ArtifactSearchProvider {
  const leaves = retryableLoad(load, forget);
  return {
    preload() {
      // Warm the first shard; a full query loads the remainder with bounded concurrency.
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A preload only warms the shards; a rejected load is forgotten, and the search that needs it loads again and returns its failure as an outcome.
      void leaves().then((providers) => providers[0]?.preload()).catch(() => undefined);
    },
    async search(query, signal, options) {
      try {
        const providers = await waitForSearchResource(leaves(), signal);
        if (providers.length === 1) return providers[0]!.search(query, signal, options);
        const hits: SearchHit<string, 'orama' | 'substring'>[] = [];
        let provider: 'orama' | 'substring' = 'orama';
        let failed = false;
        for (let offset = 0; offset < providers.length; offset += 2) {
          const results = await Promise.all(providers.slice(offset, offset + 2).map((part) => part.search(query, signal, options)));
          throwIfSearchAborted(signal);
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
      } catch (error) {
        throwIfSearchAborted(signal);
        return { status: 'unavailable', reason: searchUnavailableReason(error) };
      }
    },
  };
}

function createArtifactLeaf(
  scope: string,
  expectedKeys: ReadonlySet<string>,
  ensureManifest: () => Promise<CatalogSearchManifest>,
  resources: VerifiedSearchArtifacts,
  policy: SearchArtifactPolicy,
  forget: () => void,
): ArtifactSearchProvider {
  const primary = createOramaSearchProvider({
    provider: 'orama',
    documentCount: expectedKeys.size,
    tiers: CATALOG_SEARCH_MATCH_TIER,
    matchDocuments: matchCatalogSearchDocumentsSubstring,
    async loadIndex() {
      const manifest = await ensureManifest();
      assertDocumentFormat(manifest);
      assertOramaFormat(manifest);
      const descriptor = manifest.data.scopes[scope];
      if (!descriptor) throw new SearchResourceUnavailableError('provider-failed', 'Catalog search scope is missing from its manifest');
      if (descriptor.documentCount !== expectedKeys.size) {
        throw new SearchResourceUnavailableError(
          'provider-failed',
          'Catalog search document count mismatch',
        );
      }
      // The bytes match the manifest's hash, and the build proved they restore to
      // its admitted documents; restore checks only count, hit identity and key closure.
      const resource = await resources.loadArtifact('orama', manifest, scope);
      if (resource.kind !== 'orama') throw new SearchResourceUnavailableError('provider-failed', 'Catalog search artifact kind mismatch');
      return restoreOramaSnapshot({
        snapshot: resource.value,
        documentCount: descriptor.documentCount,
        validateDocuments: (documents) => policy.validateDocumentKeys(
          scope,
          documents,
          expectedKeys,
        ),
      });
    },
  });
  const ensureLegacy = retryableLoad(async () => {
    const manifest = await ensureManifest();
    assertDocumentFormat(manifest);
    if (!manifest.data.scopes[scope]) throw new SearchResourceUnavailableError('provider-failed', 'Catalog search scope is missing from its manifest');
    const resource = await resources.loadArtifact('legacy', manifest, scope);
    if (resource.kind !== 'legacy') throw new SearchResourceUnavailableError('provider-failed', 'Catalog search artifact kind mismatch');
    const documents = resource.value.data.documents;
    validateSearchDocumentClosure(documents, expectedKeys);
    return documents;
  }, forget);
  const fallback = createSubstringSearchProvider({
    provider: 'substring',
    async search(query, signal, options) {
      const documents = await waitForSearchResource(ensureLegacy(), signal);
      return matchCatalogSearchDocumentsSubstring(documents, query, options);
    },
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
