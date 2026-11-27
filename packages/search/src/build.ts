import { canonicalizeJson, canonicalJsonByteLength, canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { buildOramaSnapshot, restoreOramaSnapshot } from '@daoyuan/search/orama';
import {
  CATALOG_SEARCH_FORMAT,
  CATALOG_SEARCH_LIMITS,
  CATALOG_SEARCH_MANIFEST_SCHEMA_VERSION,
  catalogSearchRevisionDescriptorSchema,
  searchDocumentsCodec,
  searchShardName,
  searchManifestCodec,
  type CatalogSearchDocument,
  type CatalogSearchManifest,
  type CatalogSearchScopeDescriptor,
} from '@daoyuan/search/contracts';
import { hashSearchResourceBytes, searchShardBits, type SearchArtifactPolicy } from '@daoyuan/search/resource';

export type CatalogSearchPayload = Readonly<{ bytes: string; sha256: `sha256:${string}` }>;

const utf8 = new TextEncoder();

function sha256(value: string): Promise<`sha256:${string}`> {
  return hashSearchResourceBytes(utf8.encode(value));
}

/**
 * A document set or artifact larger than the format admits. The content
 * causes it, so building again cannot succeed.
 */
export class SearchArtifactBudgetError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'SearchArtifactBudgetError';
  }
}

const prettyJsonIndent = 2;

function formatPayloadBytes(value: unknown, pretty: boolean): string {
  const canonical = canonicalizeJson(value);
  if (!pretty) return canonical;
  return `${JSON.stringify(JSON.parse(canonical) as unknown, null, prettyJsonIndent)}\n`;
}

async function payload(value: unknown, label: string, maximumBytes: number, pretty = false): Promise<CatalogSearchPayload> {
  const bytes = formatPayloadBytes(value, pretty);
  const encoded = utf8.encode(bytes);
  if (encoded.byteLength > maximumBytes) {
    throw new SearchArtifactBudgetError(
      `${label} is ${encoded.byteLength} bytes, exceeding the ${maximumBytes} byte limit`,
    );
  }
  return Object.freeze({ bytes, sha256: await hashSearchResourceBytes(encoded) });
}

/** Throws `SearchArtifactBudgetError` when a scope holds more documents than the format admits. */
function assertSearchScopeDocumentLimit(scope: string, documents: readonly CatalogSearchDocument[]): void {
  if (documents.length > CATALOG_SEARCH_LIMITS.documentsPerScope) {
    throw new SearchArtifactBudgetError(`${scope} exceeds the Catalog search document limit`);
  }
}

export async function buildSearchScopeArtifacts(
  sourceVersion: string,
  scope: string,
  documents: readonly CatalogSearchDocument[],
  policy: SearchArtifactPolicy,
): Promise<Readonly<{
  descriptor: CatalogSearchScopeDescriptor;
  orama: CatalogSearchPayload;
  legacy: CatalogSearchPayload;
}>> {
  assertSearchScopeDocumentLimit(scope, documents);
  const documentSetHash = await sha256(canonicalizeJson(documents));
  // The document set is checked first: an oversized one fails before its index is built.
  const encodedDocuments = searchDocumentsCodec.encode({
    sourceVersion,
    scope: policy.documentScope?.(scope) ?? scope,
    documentSetHash,
    documents: [...documents],
  });
  const admittedDocuments = policy.documents.safeDecode(encodedDocuments);
  if (!admittedDocuments.success) throw admittedDocuments.error;
  const legacy = await payload(admittedDocuments.data, `${scope}.legacy.json`, CATALOG_SEARCH_LIMITS.legacyBytes, true);
  const rawSnapshot: unknown = JSON.parse(await buildOramaSnapshot(documents));
  const orama = await payload(rawSnapshot, `${scope}.orama.json`, CATALOG_SEARCH_LIMITS.oramaBytes);
  const expectedKeys = new Set(documents.map(({ key }) => key));
  const restored = await restoreOramaSnapshot({
    snapshot: rawSnapshot,
    documentCount: documents.length,
    validateDocuments: (value) => policy.validateDocumentKeys(
      scope,
      value,
      expectedKeys,
    ),
  });
  // Readers rely on this proof: the snapshot bytes restore to exactly the
  // admitted documents, so a reader that binds the bytes needs no per-document decode.
  if (!canonicalJsonEquals(restored.documents, documents)) {
    throw new TypeError(`${scope} Orama snapshot changed the canonical documents`);
  }

  return Object.freeze({
    descriptor: {
      documentCount: documents.length,
      documentSetHash,
      artifacts: {
        orama: { sha256: orama.sha256 },
        legacy: { sha256: legacy.sha256 },
      },
    },
    orama,
    legacy,
  });
}

/** Encode a content-addressed manifest without changing the persisted format. */
export async function buildSearchManifest({
  sourceVersion, generatedAt, scopes, policy,
}: Readonly<{
  sourceVersion: string;
  generatedAt: string;
  scopes: Readonly<Record<string, CatalogSearchScopeDescriptor>>;
  policy: SearchArtifactPolicy;
}>): Promise<Readonly<{
  manifest: CatalogSearchManifest;
  manifestPayload: CatalogSearchPayload;
  searchRevision: `sha256:${string}`;
}>> {
  const descriptor = catalogSearchRevisionDescriptorSchema.parse({
    schemaVersion: CATALOG_SEARCH_MANIFEST_SCHEMA_VERSION,
    data: { sourceVersion, format: CATALOG_SEARCH_FORMAT, scopes },
  });
  const searchRevision = await sha256(canonicalizeJson(descriptor));
  // The timestamp remains in the served manifest, outside its content-addressed revision.
  const encoded = (policy.encodeManifest ?? searchManifestCodec.encode)({ ...descriptor.data, generatedAt, searchRevision });
  const admitted = policy.manifest.safeDecode(encoded);
  if (!admitted.success) throw admitted.error;
  const manifest = admitted.data;
  const manifestPayload = await payload(encoded, 'manifest.json', CATALOG_SEARCH_LIMITS.manifestBytes, true);
  return Object.freeze({ manifest, manifestPayload, searchRevision });
}

type SearchShard = Readonly<{
  name: string;
  descriptor: CatalogSearchScopeDescriptor;
}>;

/** Split only a leaf that exceeds the document budget or an actual artifact limit. */
export async function buildSearchShards({
  sourceVersion, scope, documents, targetBytes, documentBytes, maxDepth, previous, policy, writeShard,
}: Readonly<{
  sourceVersion: string;
  scope: string;
  documents: readonly CatalogSearchDocument[];
  targetBytes: number;
  documentBytes: number;
  maxDepth: number;
  previous: Readonly<Record<string, CatalogSearchScopeDescriptor>>;
  policy: SearchArtifactPolicy;
  writeShard(name: string, payloads: Readonly<Record<'orama' | 'legacy', CatalogSearchPayload>>): Promise<void>;
}>): Promise<SearchShard[]> {
  // Account for brackets and separators without serializing an oversized parent array.
  const sizes = new Map(documents.map((document) => [document, canonicalJsonByteLength(document)]));
  const bits = new Map<string, string>();
  async function visit(prefix: string, items: readonly CatalogSearchDocument[]): Promise<SearchShard[]> {
    const name = searchShardName(scope, prefix);
    let built: Awaited<ReturnType<typeof buildSearchScopeArtifacts>>;
    try {
      assertSearchScopeDocumentLimit(name, items);
      const bytes = items.reduce((sum, doc) => sum + sizes.get(doc)!, 2 + Math.max(items.length - 1, 0));
      const limit = items.length > 1 && prefix.length < maxDepth ? targetBytes : documentBytes;
      if (bytes > limit) {
        throw new SearchArtifactBudgetError(`Search documents are ${bytes} bytes, exceeding ${limit}`);
      }
      const saved = previous[name];
      if (saved && saved.documentSetHash === await sha256(canonicalizeJson(items))) {
        return [{ name, descriptor: saved }];
      }
      built = await buildSearchScopeArtifacts(sourceVersion, name, items, policy);
    } catch (error) {
      if (!(error instanceof SearchArtifactBudgetError)) throw error;
      if (items.length <= 1 || prefix.length >= maxDepth) {
        throw new SearchArtifactBudgetError(`${items[0]?.key} at prefix "${prefix}": ${error.message}`, { cause: error });
      }
      const left: CatalogSearchDocument[] = [];
      const right: CatalogSearchDocument[] = [];
      for (const document of items) {
        const path = bits.get(document.key) ?? await searchShardBits(document.key, maxDepth);
        bits.set(document.key, path);
        (path[prefix.length] === '0' ? left : right).push(document);
      }
      const leaves = left.length ? await visit(prefix + '0', left) : [];
      if (right.length) leaves.push(...await visit(prefix + '1', right));
      return leaves;
    }
    await writeShard(name, built);
    return [{ name, descriptor: built.descriptor }];
  }
  return visit('', documents);
}
