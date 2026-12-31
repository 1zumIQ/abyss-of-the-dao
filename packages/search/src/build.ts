import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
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
import { hashSearchResourceBytes, searchShardBits, type CatalogSearchArtifactKind, type SearchArtifactPolicy } from '@daoyuan/search/resource';

export type CatalogSearchPayload = Readonly<{ bytes: string; sha256: `sha256:${string}` }>;

const utf8 = new TextEncoder();

function sha256(value: string): Effect.Effect<`sha256:${string}`, unknown> {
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

const payload = Effect.fn('search.payload')(function* (
  value: unknown,
  label: string,
  maximumBytes: number,
  pretty: boolean = false,
): Effect.fn.Return<CatalogSearchPayload, unknown> {
  const bytes = formatPayloadBytes(value, pretty);
  const encoded = utf8.encode(bytes);
  if (encoded.byteLength > maximumBytes) {
    return yield* Effect.fail(new SearchArtifactBudgetError(
      `${label} is ${encoded.byteLength} bytes, exceeding the ${maximumBytes} byte limit`,
    ));
  }
  return Object.freeze({ bytes, sha256: yield* hashSearchResourceBytes(encoded) });
});

/** Fails with `SearchArtifactBudgetError` when a scope holds more documents than the format admits. */
function assertSearchScopeDocumentLimit(
  scope: string,
  documents: readonly CatalogSearchDocument[],
): Effect.Effect<void, SearchArtifactBudgetError> {
  return documents.length > CATALOG_SEARCH_LIMITS.documentsPerScope
    ? Effect.fail(new SearchArtifactBudgetError(`${scope} exceeds the Catalog search document limit`))
    : Effect.void;
}

type SearchScopeArtifacts = Readonly<{
  descriptor: CatalogSearchScopeDescriptor;
  orama: CatalogSearchPayload;
  legacy: CatalogSearchPayload;
}>;

export const buildSearchScopeArtifacts = Effect.fn('search.build-scope-artifacts')(function* (
  sourceVersion: string,
  scope: string,
  documents: readonly CatalogSearchDocument[],
  policy: SearchArtifactPolicy,
): Effect.fn.Return<SearchScopeArtifacts, unknown> {
  yield* assertSearchScopeDocumentLimit(scope, documents);
  const documentSetHash = yield* sha256(canonicalizeJson(documents));
  // The document set is checked first: an oversized one fails before its index is built.
  const encodedDocuments = searchDocumentsCodec.encode({
    sourceVersion,
    scope: policy.documentScope?.(scope) ?? scope,
    documentSetHash,
    documents: [...documents],
  });
  const admittedDocuments = policy.documents.safeDecode(encodedDocuments);
  if (!admittedDocuments.success) return yield* Effect.fail(admittedDocuments.error);
  const legacy = yield* payload(admittedDocuments.data, `${scope}.legacy.json`, CATALOG_SEARCH_LIMITS.artifactBytes.legacy, true);
  const rawSnapshot: unknown = JSON.parse(yield* buildOramaSnapshot(documents));
  const orama = yield* payload(rawSnapshot, `${scope}.orama.json`, CATALOG_SEARCH_LIMITS.artifactBytes.orama);
  const expectedKeys = new Set(documents.map(({ key }) => key));
  const restored = yield* restoreOramaSnapshot({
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
    return yield* Effect.fail(new TypeError(`${scope} Orama snapshot changed the canonical documents`));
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
});

type SearchManifestBuild = Readonly<{
  manifest: CatalogSearchManifest;
  manifestPayload: CatalogSearchPayload;
  searchRevision: `sha256:${string}`;
}>;

/** Encode a content-addressed manifest without changing the persisted format. */
export const buildSearchManifest = Effect.fn('search.build-manifest')(function* ({
  sourceVersion, generatedAt, scopes, policy,
}: Readonly<{
  sourceVersion: string;
  generatedAt: string;
  scopes: Readonly<Record<string, CatalogSearchScopeDescriptor>>;
  policy: SearchArtifactPolicy;
}>): Effect.fn.Return<SearchManifestBuild, unknown> {
  const descriptor = yield* Effect.try({
    try: () => catalogSearchRevisionDescriptorSchema.parse({
      schemaVersion: CATALOG_SEARCH_MANIFEST_SCHEMA_VERSION,
      data: { sourceVersion, format: CATALOG_SEARCH_FORMAT, scopes },
    }),
    catch: (cause) => cause,
  });
  const searchRevision = yield* sha256(canonicalizeJson(descriptor));
  // The timestamp remains in the served manifest, outside its content-addressed revision.
  const encoded = yield* Effect.try({
    try: () => (policy.encodeManifest ?? searchManifestCodec.encode)({ ...descriptor.data, generatedAt, searchRevision }),
    catch: (cause) => cause,
  });
  const admitted = policy.manifest.safeDecode(encoded);
  if (!admitted.success) return yield* Effect.fail(admitted.error);
  const manifest = admitted.data;
  const manifestPayload = yield* payload(encoded, 'manifest.json', CATALOG_SEARCH_LIMITS.manifestBytes, true);
  return Object.freeze({ manifest, manifestPayload, searchRevision });
});

type SearchShard = Readonly<{
  name: string;
  descriptor: CatalogSearchScopeDescriptor;
}>;

type ShardAttempt =
  | Readonly<{ kind: 'saved'; descriptor: CatalogSearchScopeDescriptor }>
  | Readonly<{ kind: 'built'; built: SearchScopeArtifacts }>
  | Readonly<{ kind: 'over-budget'; error: SearchArtifactBudgetError }>;

const isBudgetError = (error: unknown): error is SearchArtifactBudgetError => error instanceof SearchArtifactBudgetError;

/** Split only a leaf that exceeds the document budget or an actual artifact limit. */
export const buildSearchShards = Effect.fn('search.build-shards')(function* ({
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
  writeShard(name: string, payloads: Readonly<Record<CatalogSearchArtifactKind, CatalogSearchPayload>>): Promise<void>;
}>): Effect.fn.Return<SearchShard[], unknown> {
  // Account for brackets and separators without serializing an oversized parent array.
  const sizes = new Map(documents.map((document) => [document, canonicalJsonByteLength(document)]));
  const bits = new Map<string, string>();
  const attempt = (name: string, prefix: string, items: readonly CatalogSearchDocument[]) => Effect.gen(function* (): Effect.fn.Return<ShardAttempt, unknown> {
    yield* assertSearchScopeDocumentLimit(name, items);
    const bytes = items.reduce((sum, doc) => sum + sizes.get(doc)!, 2 + Math.max(items.length - 1, 0));
    const limit = items.length > 1 && prefix.length < maxDepth ? targetBytes : documentBytes;
    if (bytes > limit) {
      return yield* Effect.fail(new SearchArtifactBudgetError(`Search documents are ${bytes} bytes, exceeding ${limit}`));
    }
    const saved = previous[name];
    if (saved && saved.documentSetHash === (yield* sha256(canonicalizeJson(items)))) {
      return { kind: 'saved', descriptor: saved };
    }
    return { kind: 'built', built: yield* buildSearchScopeArtifacts(sourceVersion, name, items, policy) };
  }).pipe(Effect.catchIf(isBudgetError, (error) => Effect.succeed<ShardAttempt>({ kind: 'over-budget', error })));
  const visit = (prefix: string, items: readonly CatalogSearchDocument[]): Effect.Effect<SearchShard[], unknown> => Effect.gen(function* () {
    const name = searchShardName(scope, prefix);
    const outcome = yield* attempt(name, prefix, items);
    if (outcome.kind === 'saved') return [{ name, descriptor: outcome.descriptor }];
    if (outcome.kind === 'over-budget') {
      const { error } = outcome;
      if (items.length <= 1 || prefix.length >= maxDepth) {
        return yield* Effect.fail(new SearchArtifactBudgetError(`${items[0]?.key} at prefix "${prefix}": ${error.message}`, { cause: error }));
      }
      const left: CatalogSearchDocument[] = [];
      const right: CatalogSearchDocument[] = [];
      for (const document of items) {
        const path = bits.get(document.key) ?? (yield* searchShardBits(document.key, maxDepth));
        bits.set(document.key, path);
        (path[prefix.length] === '0' ? left : right).push(document);
      }
      const leaves = left.length ? yield* visit(prefix + '0', left) : [];
      if (right.length) leaves.push(...yield* visit(prefix + '1', right));
      return leaves;
    }
    const { built } = outcome;
    yield* portStep(() => writeShard(name, built));
    return [{ name, descriptor: built.descriptor }];
  });
  return yield* visit('', documents);
});
