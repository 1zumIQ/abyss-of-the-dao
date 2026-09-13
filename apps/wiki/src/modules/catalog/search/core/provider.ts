import {
  CATALOG_SEARCH_FORMAT,
  CATALOG_SEARCH_LIMITS,
  CATALOG_SEARCH_MATCH_TIER,
  canonicalizeCatalogSearchDocuments,
  catalogSearchDocumentSchema,
  catalogSearchDocumentsCodec,
  catalogSearchManifestCodec,
  catalogSearchOramaSnapshotSchema,
  createCatalogSearchRevisionDescriptor,
  validateCatalogSearchDocumentClosure,
  type CatalogSearchManifest,
  type CatalogSearchScope,
} from '@daoyuan/catalog/search/contracts';
import { matchCatalogSearchDocumentsSubstring } from '@daoyuan/catalog/search/substring';
import type { ConcreteVersionKey } from '@daoyuan/catalog/versioning';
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

export type WikiCatalogSearchProvider = SearchProvider<
  string,
  'orama' | 'substring'
>;

export type CatalogSearchIdentity = Readonly<{
  sourceVersion: ConcreteVersionKey;
  generatedAt: string;
  scope: CatalogSearchScope;
}>;

export type WikiCatalogSearchResourceTarget =
  | Readonly<{
      kind: 'manifest';
      version: ConcreteVersionKey;
    }>
  | Readonly<{
      kind: 'artifact';
      version: ConcreteVersionKey;
      scope: CatalogSearchScope;
      artifact: 'orama' | 'legacy';
    }>;

export type WikiCatalogSearchResourceReader = (
  target: WikiCatalogSearchResourceTarget,
) => Promise<unknown>;

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });
const utf8Encoder = new TextEncoder();

async function sha256(bytes: Uint8Array): Promise<`sha256:${string}`> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    Uint8Array.from(bytes).buffer,
  );
  const hex = [...new Uint8Array(digest)]
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('');
  return `sha256:${hex}`;
}

async function readResourceBytes(
  reader: WikiCatalogSearchResourceReader,
  target: WikiCatalogSearchResourceTarget,
  maxBytes: number,
): Promise<Uint8Array> {
  let input: unknown;
  try {
    input = await reader(target);
  } catch (error) {
    if (error instanceof SearchResourceUnavailableError) throw error;
    throw new SearchResourceUnavailableError(
      'provider-failed',
      'Catalog search resource provider failed',
      { cause: error },
    );
  }
  if (!(input instanceof Uint8Array)) {
    throw new SearchResourceUnavailableError(
      'provider-failed',
      'Catalog search resource provider returned invalid bytes',
    );
  }
  if (input.byteLength > maxBytes) {
    throw new SearchResourceUnavailableError(
      'provider-failed',
      'Catalog search resource exceeds its budget',
    );
  }
  return input;
}

function parseJsonBytes(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(utf8Decoder.decode(bytes)) as unknown;
  } catch (error) {
    throw new SearchResourceUnavailableError(
      'provider-failed',
      'Catalog search resource is not valid UTF-8 JSON',
      { cause: error },
    );
  }
}

function assertManifestIdentity(
  manifest: CatalogSearchManifest,
  identity: CatalogSearchIdentity,
  revision: `sha256:${string}`,
): void {
  if (
    manifest.data.sourceVersion !== identity.sourceVersion
    || manifest.data.generatedAt !== identity.generatedAt
    || manifest.data.searchRevision !== revision
  ) {
    throw new SearchResourceUnavailableError(
      'provider-failed',
      'Catalog search manifest identity mismatch',
    );
  }
}

async function loadManifest(
  reader: WikiCatalogSearchResourceReader,
  identity: CatalogSearchIdentity,
  revision: `sha256:${string}`,
): Promise<CatalogSearchManifest> {
  const bytes = await readResourceBytes(
    reader,
    { kind: 'manifest', version: identity.sourceVersion },
    CATALOG_SEARCH_LIMITS.manifestBytes,
  );
  const decoded = catalogSearchManifestCodec.safeDecode(parseJsonBytes(bytes));
  if (!decoded.success) {
    throw new SearchResourceUnavailableError(
      'provider-failed',
      'Catalog search manifest schema mismatch',
      { cause: decoded.error },
    );
  }
  assertManifestIdentity(decoded.data, identity, revision);
  const descriptor = createCatalogSearchRevisionDescriptor(decoded.data);
  if (await sha256(utf8Encoder.encode(canonicalizeJson(descriptor))) !== revision) {
    throw new SearchResourceUnavailableError(
      'provider-failed',
      'Catalog search manifest revision mismatch',
    );
  }
  return decoded.data;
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

async function assertPayloadHash(
  bytes: Uint8Array,
  expected: string,
): Promise<void> {
  if (await sha256(bytes) !== expected) {
    throw new SearchResourceUnavailableError(
      'provider-failed',
      'Catalog search payload hash mismatch',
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
  const canonical = canonicalizeCatalogSearchDocuments(
    documents.map((document) => catalogSearchDocumentSchema.parse(document)),
  );
  if (await sha256(utf8Encoder.encode(canonicalizeJson(canonical))) !== expected) {
    throw new SearchResourceUnavailableError(
      'provider-failed',
      'Catalog search document set hash mismatch',
    );
  }
}

function providerCacheKey(
  namespace: string,
  identity: CatalogSearchIdentity,
  revision: `sha256:${string}`,
): string {
  return `${namespace}:${identity.sourceVersion}:${revision}:${identity.scope}`;
}

const providerCache = new Map<string, WikiCatalogSearchProvider>();

export function getWikiCatalogSearchProviderCore({
  cacheNamespace,
  identity,
  expectedKeys: expectedKeysInput,
  revision,
  readResource,
}: Readonly<{
  cacheNamespace: 'browser' | 'server';
  identity: CatalogSearchIdentity;
  expectedKeys: readonly string[];
  revision: `sha256:${string}`;
  readResource: WikiCatalogSearchResourceReader;
}>): WikiCatalogSearchProvider {
  const cacheKey = providerCacheKey(cacheNamespace, identity, revision);
  const cached = providerCache.get(cacheKey);
  if (cached) return cached;

  const expectedKeys = new Set(expectedKeysInput);
  if (expectedKeys.size !== expectedKeysInput.length) {
    throw new TypeError('Catalog search expected keys must be unique');
  }
  let manifestPromise: Promise<CatalogSearchManifest> | null = null;
  const ensureManifest = () => {
    manifestPromise ??= loadManifest(readResource, identity, revision);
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
      if (descriptor.documentCount !== expectedKeys.size) {
        throw new SearchResourceUnavailableError(
          'provider-failed',
          'Catalog search document count mismatch',
        );
      }
      const bytes = await readResourceBytes(
        readResource,
        {
          kind: 'artifact',
          version: identity.sourceVersion,
          scope: identity.scope,
          artifact: 'orama',
        },
        CATALOG_SEARCH_LIMITS.oramaBytes,
      );
      await assertPayloadHash(bytes, descriptor.artifacts.orama.sha256);
      const snapshot = catalogSearchOramaSnapshotSchema.parse(
        parseJsonBytes(bytes),
      );
      const restored = await restoreOramaSnapshot({
        snapshot,
        documentCount: descriptor.documentCount,
        decodeDocument: (value) => catalogSearchDocumentSchema.parse(value),
        validateDocuments: (documents) => validateCatalogSearchDocumentClosure(
          identity.scope,
          documents.map((document) => catalogSearchDocumentSchema.parse(document)),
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
      const bytes = await readResourceBytes(
        readResource,
        {
          kind: 'artifact',
          version: identity.sourceVersion,
          scope: identity.scope,
          artifact: 'legacy',
        },
        CATALOG_SEARCH_LIMITS.legacyBytes,
      );
      await assertPayloadHash(bytes, descriptor.artifacts.legacy.sha256);
      const decoded = catalogSearchDocumentsCodec.safeDecode(parseJsonBytes(bytes));
      if (
        !decoded.success
        || decoded.data.data.sourceVersion !== identity.sourceVersion
        || decoded.data.data.scope !== identity.scope
        || decoded.data.data.documentSetHash !== descriptor.documentSetHash
      ) {
        throw new SearchResourceUnavailableError(
          'provider-failed',
          'Catalog substring search payload mismatch',
          { cause: decoded.success ? undefined : decoded.error },
        );
      }
      validateCatalogSearchDocumentClosure(
        identity.scope,
        decoded.data.data.documents,
        expectedKeys,
      );
      await assertDocumentSet(
        decoded.data.data.documents,
        descriptor.documentSetHash,
      );
      return decoded.data.data.documents;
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

export function resetWikiCatalogSearchProviderCore(
  cacheNamespace: 'browser' | 'server',
  identity: CatalogSearchIdentity,
  revision: `sha256:${string}`,
): void {
  providerCache.delete(providerCacheKey(cacheNamespace, identity, revision));
}
