import {
  CATALOG_SEARCH_FORMAT,
  CATALOG_SEARCH_MATCH_TIER,
  canonicalizeCatalogSearchDocuments,
  catalogSearchDocumentSchema,
  validateSearchDocumentClosure,
  type CatalogSearchManifest,
} from '@daoyuan/search/contracts';
import { matchCatalogSearchDocumentsSubstring } from '@daoyuan/search/substring';
import {
  decodeCatalogSearchManifestResource,
  decodeCatalogSearchArtifactResource,
  hashSearchResourceBytes,
  type CatalogSearchArtifactKind,
  type CatalogSearchArtifactResource,
  type SearchArtifactPolicy,
} from '@daoyuan/search/resource';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import {
  createFallbackSearchProvider,
  SearchResourceUnavailableError,
  waitForSearchResource,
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
  loadArtifact(kind: CatalogSearchArtifactKind, manifest: CatalogSearchManifest): Promise<CatalogSearchArtifactResource>;
}>;

const utf8Encoder = new TextEncoder();

/** Admit bytes received across a boundary using the same decoder as the server loaders. */
export function decodeSearchArtifactResources(
  identity: SearchArtifactIdentity,
  policy: SearchArtifactPolicy,
  readBytes: (kind: 'manifest' | CatalogSearchArtifactKind) => Promise<unknown>,
): VerifiedSearchArtifacts {
  return {
    async loadManifest() {
      return (await decodeCatalogSearchManifestResource(identity.sourceVersion, null, await readBytes('manifest'), policy)).manifest;
    },
    async loadArtifact(kind, manifest) {
      return decodeCatalogSearchArtifactResource(identity.sourceVersion, identity.scope, kind, await readBytes(kind), manifest, policy);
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

async function assertDocumentSet(
  documents: readonly Readonly<{
    key: string;
    title: string;
    aliases: readonly string[];
    keywords: readonly string[];
    content: string;
    pinyin: readonly string[];
    pinyinInitials: string;
  }>[],
  expected: string,
): Promise<void> {
  const canonical = canonicalizeCatalogSearchDocuments(documents);
  if (await hashSearchResourceBytes(utf8Encoder.encode(canonicalizeJson(canonical))) !== expected) {
    throw new SearchResourceUnavailableError(
      'provider-failed',
      'Catalog search document set hash mismatch',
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

const providerCache = new Map<string, ArtifactSearchProvider>();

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
  const cached = providerCache.get(cacheKey);
  if (cached) return cached;

  const expectedKeys = new Set(expectedKeysInput);
  if (expectedKeys.size !== expectedKeysInput.length) {
    throw new TypeError('Catalog search expected keys must be unique');
  }
  // A provider whose resources failed to load would answer every later search
  // with that failure; dropping it lets the next caller load them again.
  const forget = (): void => {
    if (providerCache.get(cacheKey) === provider) providerCache.delete(cacheKey);
  };
  let manifestPromise: Promise<CatalogSearchManifest> | null = null;
  const ensureManifest = () => {
    if (manifestPromise === null) {
      const loading = resources.loadManifest().then((manifest) => {
        if (manifest.data.sourceVersion !== identity.sourceVersion || manifest.data.searchRevision !== revision) {
          throw new SearchResourceUnavailableError('provider-failed', 'Catalog search manifest revision mismatch');
        }
        return manifest;
      });
      manifestPromise = loading;
      loading.catch(() => {
        if (manifestPromise === loading) manifestPromise = null;
        forget();
      });
    }
    return manifestPromise;
  };
  const primary = createOramaSearchProvider({
    provider: 'orama',
    documentCount: expectedKeys.size,
    tiers: CATALOG_SEARCH_MATCH_TIER,
    matchDocuments: matchCatalogSearchDocumentsSubstring,
    async loadIndex() {
      const manifest = await ensureManifest();
      assertDocumentFormat(manifest);
      assertOramaFormat(manifest);
      const descriptor = manifest.data.scopes[identity.scope];
      if (!descriptor) throw new SearchResourceUnavailableError('provider-failed', 'Catalog search scope is missing from its manifest');
      if (descriptor.documentCount !== expectedKeys.size) {
        throw new SearchResourceUnavailableError(
          'provider-failed',
          'Catalog search document count mismatch',
        );
      }
      const resource = await resources.loadArtifact('orama', manifest);
      if (resource.kind !== 'orama') throw new SearchResourceUnavailableError('provider-failed', 'Catalog search artifact kind mismatch');
      const restored = await restoreOramaSnapshot({
        snapshot: resource.value,
        documentCount: descriptor.documentCount,
        decodeDocument: (value) => catalogSearchDocumentSchema.parse(value),
        validateDocuments: (documents) => policy.validateDocumentKeys(
          identity.scope,
          documents,
          expectedKeys,
        ),
      });
      await assertDocumentSet(restored.documents, descriptor.documentSetHash);
      return restored;
    },
  });
  let legacyPromise: Promise<readonly Readonly<{
    key: string;
    title: string;
    aliases: string[];
    keywords: string[];
    content: string;
    pinyin: string[];
    pinyinInitials: string;
  }>[]> | null = null;
  const ensureLegacy = () => {
    if (legacyPromise === null) {
      const loading = (async () => {
        const manifest = await ensureManifest();
        assertDocumentFormat(manifest);
        const descriptor = manifest.data.scopes[identity.scope];
        if (!descriptor) throw new SearchResourceUnavailableError('provider-failed', 'Catalog search scope is missing from its manifest');
        const resource = await resources.loadArtifact('legacy', manifest);
        if (resource.kind !== 'legacy') throw new SearchResourceUnavailableError('provider-failed', 'Catalog search artifact kind mismatch');
        const { value } = resource;
        // The policy's documents codec admitted every key; only the closure is left.
        validateSearchDocumentClosure(value.data.documents, expectedKeys);
        await assertDocumentSet(
          value.data.documents,
          descriptor.documentSetHash,
        );
        return value.data.documents;
      })();
      legacyPromise = loading;
      loading.catch(() => {
        if (legacyPromise === loading) legacyPromise = null;
        forget();
      });
    }
    return legacyPromise;
  };
  const fallback = createSubstringSearchProvider({
    provider: 'substring',
    async search(query, signal, options) {
      const documents = await waitForSearchResource(ensureLegacy(), signal);
      return matchCatalogSearchDocumentsSubstring(documents, query, options);
    },
  });
  const provider = createFallbackSearchProvider({ primary, fallback });
  providerCache.set(cacheKey, provider);
  return provider;
}

export function resetArtifactSearchProvider(
  cacheNamespace: 'browser' | 'server',
  identity: SearchArtifactIdentity,
  revision: `sha256:${string}`,
): void {
  providerCache.delete(providerCacheKey(cacheNamespace, identity, revision));
}
