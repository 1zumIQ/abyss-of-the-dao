import {
  CATALOG_SEARCH_FORMAT,
  CATALOG_SEARCH_MATCH_TIER,
  canonicalizeCatalogSearchDocuments,
  catalogSearchDocumentSchema,
  createCatalogSearchRevisionDescriptor,
  type CatalogSearchManifest,
} from '@daoyuan/search/contracts';
import { matchCatalogSearchDocumentsSubstring } from '@daoyuan/search/substring';
import {
  decodeCatalogSearchManifestResource,
  decodeCatalogSearchArtifactResource,
  hashSearchResourceBytes,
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

export type SearchArtifactIdentity<Version extends string = string, Scope extends string = string> = Readonly<{
  sourceVersion: Version;
  generatedAt: string;
  scope: Scope;
}>;

type SearchArtifactResourceTarget<Version extends string, Scope extends string> =
  | Readonly<{
      kind: 'manifest';
      version: Version;
    }>
  | Readonly<{
      kind: 'artifact';
      version: Version;
      scope: Scope;
      artifact: 'orama' | 'legacy';
    }>;

export type SearchArtifactResourceReader<Version extends string = string, Scope extends string = string> = (
  target: SearchArtifactResourceTarget<Version, Scope>,
  manifest?: CatalogSearchManifest,
) => Promise<unknown>;

const utf8Encoder = new TextEncoder();

async function readSearchResource<Version extends string, Scope extends string>(
  reader: SearchArtifactResourceReader<Version, Scope>,
  target: SearchArtifactResourceTarget<Version, Scope>,
  manifest?: CatalogSearchManifest,
): Promise<unknown> {
  try {
    return await reader(target, manifest);
  } catch (error) {
    if (error instanceof SearchResourceUnavailableError) throw error;
    throw new SearchResourceUnavailableError(
      'provider-failed',
      'Catalog search resource provider failed',
      { cause: error },
    );
  }
}

async function loadManifest<Version extends string, Scope extends string>(
  reader: SearchArtifactResourceReader<Version, Scope>,
  identity: SearchArtifactIdentity<Version, Scope>,
  revision: `sha256:${string}`,
  policy: SearchArtifactPolicy,
): Promise<CatalogSearchManifest> {
  const { manifest } = await decodeCatalogSearchManifestResource(
    identity.sourceVersion,
    revision,
    await readSearchResource(reader, { kind: 'manifest', version: identity.sourceVersion }),
    policy,
  );
  if (manifest.data.generatedAt !== identity.generatedAt) {
    throw new SearchResourceUnavailableError(
      'provider-failed',
      'Catalog search manifest identity mismatch',
    );
  }
  const descriptor = createCatalogSearchRevisionDescriptor(manifest);
  if (await hashSearchResourceBytes(utf8Encoder.encode(canonicalizeJson(descriptor))) !== revision) {
    throw new SearchResourceUnavailableError(
      'provider-failed',
      'Catalog search manifest revision mismatch',
    );
  }
  return manifest;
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

export function getArtifactSearchProvider<Version extends string, Scope extends string>({
  cacheNamespace,
  identity,
  expectedKeys: expectedKeysInput,
  revision,
  readResource,
  policy,
}: Readonly<{
  cacheNamespace: 'browser' | 'server';
  identity: SearchArtifactIdentity<Version, Scope>;
  expectedKeys: readonly string[];
  revision: `sha256:${string}`;
  readResource: SearchArtifactResourceReader<Version, Scope>;
  policy: SearchArtifactPolicy;
}>): ArtifactSearchProvider {
  const cacheKey = providerCacheKey(cacheNamespace, identity, revision);
  const cached = providerCache.get(cacheKey);
  if (cached) return cached;

  const expectedKeys = new Set(expectedKeysInput);
  if (expectedKeys.size !== expectedKeysInput.length) {
    throw new TypeError('Catalog search expected keys must be unique');
  }
  let manifestPromise: Promise<CatalogSearchManifest> | null = null;
  const ensureManifest = () => {
    manifestPromise ??= loadManifest(readResource, identity, revision, policy);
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
      const resource = await decodeCatalogSearchArtifactResource(
        identity.sourceVersion,
        identity.scope,
        'orama',
        await readSearchResource(readResource, {
          kind: 'artifact', version: identity.sourceVersion, scope: identity.scope, artifact: 'orama',
        }, manifest),
        manifest,
        policy,
      );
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
    legacyPromise ??= (async () => {
      const manifest = await ensureManifest();
      assertDocumentFormat(manifest);
      const descriptor = manifest.data.scopes[identity.scope];
      if (!descriptor) throw new SearchResourceUnavailableError('provider-failed', 'Catalog search scope is missing from its manifest');
      const { value } = await decodeCatalogSearchArtifactResource(
        identity.sourceVersion,
        identity.scope,
        'legacy',
        await readSearchResource(readResource, {
          kind: 'artifact', version: identity.sourceVersion, scope: identity.scope, artifact: 'legacy',
        }, manifest),
        manifest,
        policy,
      );
      policy.validateDocumentKeys(
        identity.scope,
        value.data.documents,
        expectedKeys,
      );
      await assertDocumentSet(
        value.data.documents,
        descriptor.documentSetHash,
      );
      return value.data.documents;
    })();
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
