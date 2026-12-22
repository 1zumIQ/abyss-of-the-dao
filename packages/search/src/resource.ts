import * as Effect from 'effect/Effect';

import { digestSha256, digestSha256Hex } from '@daoyuan/crypto/sha256';
import { portStep } from '@daoyuan/effect-kit/ports';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import {
  CATALOG_SEARCH_LIMITS,
  createCatalogSearchRevisionDescriptor,
  type searchDocumentsCodec,
  type CatalogSearchManifestData,
  catalogSearchOramaSnapshotSchema,
  type CatalogSearchManifest,
  type CatalogSearchDocument,
  type CatalogSearchDocuments,
} from '@daoyuan/search/contracts';

/** Content integrations refine the shared format before resources enter an index. */
export type SearchArtifactPolicy = Readonly<{
  manifest: { safeDecode(value: unknown): { success: true; data: CatalogSearchManifest } | { success: false; error: Error } };
  encodeManifest?(data: CatalogSearchManifestData): unknown;
  /** Physical manifest scope to the logical scope stored in document payloads. */
  documentScope?(scope: string): string;
  documents: Pick<typeof searchDocumentsCodec, 'safeDecode'>;
  validateDocumentKeys(scope: string, documents: readonly Pick<CatalogSearchDocument, 'key'>[], expectedKeys: ReadonlySet<string>): void;
}>;

/** The artifacts every manifest scope binds: a native Orama index and its document set. */
export const CATALOG_SEARCH_ARTIFACT_KINDS = ['orama', 'legacy'] as const satisfies readonly (
  keyof CatalogSearchManifest['data']['scopes'][string]['artifacts']
)[];
export type CatalogSearchArtifactKind = typeof CATALOG_SEARCH_ARTIFACT_KINDS[number];

export type CatalogSearchResource = Readonly<{
  bytes: Uint8Array<ArrayBuffer>;
  sha256: `sha256:${string}`;
}>;

type CatalogSearchManifestResource = Readonly<{
  manifest: CatalogSearchManifest;
  resource: CatalogSearchResource;
}>;

export type CatalogSearchArtifactResource =
  | Readonly<CatalogSearchResource & { kind: 'legacy'; value: CatalogSearchDocuments }>
  | Readonly<CatalogSearchResource & { kind: 'orama'; value: unknown }>;

const NOT_BYTES = 'Catalog search resource loader must return bytes';
const utf8Decoder = new TextDecoder('utf-8', { fatal: true });
const utf8Encoder = new TextEncoder();

function resourceFailure(
  message: string,
  resourceBytes: number,
  options: ErrorOptions & { resourceByteLimit?: number } = {},
): Error {
  return Object.assign(new Error(message, options), {
    resourceBytes,
    ...(options.resourceByteLimit === undefined ? {} : { resourceByteLimit: options.resourceByteLimit }),
  });
}

/** One digest implementation for resource bytes and canonical search identities. */
export const hashSearchResourceBytes = Effect.fn('search.hash-resource-bytes')(function* (
  bytes: Uint8Array<ArrayBuffer>,
): Effect.fn.Return<`sha256:${string}`, unknown> {
  return `sha256:${yield* portStep(() => digestSha256Hex(bytes))}`;
});

/** The search revision a manifest's own descriptor hashes to: the only `searchRevision` it may declare. */
export function catalogSearchManifestRevision(manifest: CatalogSearchManifest): Effect.Effect<`sha256:${string}`, unknown> {
  return hashSearchResourceBytes(utf8Encoder.encode(canonicalizeJson(createCatalogSearchRevisionDescriptor(manifest))));
}

/** SHA-256 of the UTF-8 document key, most significant bit first. */
export const searchShardBits = Effect.fn('search.shard-bits')(function* (key: string, depth: number) {
  const digest = yield* portStep(() => digestSha256(utf8Encoder.encode(key)));
  const prefix = new Uint8Array(digest).subarray(0, Math.ceil(depth / 8));
  return Array.from(prefix, (byte) => byte.toString(2).padStart(8, '0')).join('').slice(0, depth);
});

const readSearchResourceBytes = Effect.fn('search.read-resource-bytes')(function* (
  input: unknown,
  maxBytes: number,
): Effect.fn.Return<CatalogSearchResource, unknown> {
  if (!(input instanceof Uint8Array)) {
    return yield* Effect.fail(new TypeError(NOT_BYTES));
  }
  if (input.byteLength > maxBytes) {
    return yield* Effect.fail(resourceFailure('Catalog search resource exceeds its server budget', input.byteLength, { resourceByteLimit: maxBytes }));
  }

  const bytes: Uint8Array<ArrayBuffer> = input.buffer instanceof ArrayBuffer
    ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
    : Uint8Array.from(input);
  return Object.freeze({ bytes, sha256: yield* hashSearchResourceBytes(bytes) });
});

function decodeSearchJson(resource: CatalogSearchResource): Effect.Effect<unknown, Error> {
  return Effect.try({
    try: () => JSON.parse(utf8Decoder.decode(resource.bytes)) as unknown,
    catch: (error) => resourceFailure('Catalog search resource is not valid UTF-8 JSON', resource.bytes.byteLength, { cause: error }),
  });
}

/**
 * A manifest of `version` whose descriptor hashes to its declared revision
 * and, when supplied, to the expected revision.
 */
export const decodeCatalogSearchManifestResource = Effect.fn('search.decode-manifest-resource')(function* (
  version: string,
  expectedSearchRevision: `sha256:${string}` | null,
  input: unknown,
  policy: SearchArtifactPolicy,
): Effect.fn.Return<CatalogSearchManifestResource, unknown> {
  const resource = yield* readSearchResourceBytes(input, CATALOG_SEARCH_LIMITS.manifestBytes);
  const decoded = policy.manifest.safeDecode(yield* decodeSearchJson(resource));
  if (
    !decoded.success
    || decoded.data.data.sourceVersion !== version
    || (expectedSearchRevision !== null && decoded.data.data.searchRevision !== expectedSearchRevision)
    || decoded.data.data.searchRevision !== (yield* catalogSearchManifestRevision(decoded.data))
  ) {
    return yield* Effect.fail(resourceFailure(`Invalid Catalog search manifest for ${version}`, resource.bytes.byteLength, {
      cause: decoded.success ? undefined : decoded.error,
    }));
  }

  return Object.freeze({ manifest: decoded.data, resource });
});

/** Why stored bytes are not the artifact a manifest binds. */
export type SearchArtifactFault = 'not-listed' | 'over-budget' | 'mismatched';

export class SearchArtifactBytesError extends Error {
  constructor(readonly fault: SearchArtifactFault, message: string, readonly resourceBytes: number, options?: ErrorOptions) {
    super(message, options);
    this.name = 'SearchArtifactBytesError';
  }
}

/** One artifact's bytes, within its budget and with the SHA-256 its verified manifest binds; not decoded. */
export const verifyCatalogSearchArtifactBytes = Effect.fn('search.verify-artifact-bytes')(function* (
  scope: string,
  kind: CatalogSearchArtifactKind,
  bytes: Uint8Array,
  manifest: CatalogSearchManifest,
): Effect.fn.Return<CatalogSearchResource, unknown> {
  const { scopes } = manifest.data;
  const fail = (fault: SearchArtifactFault, reason: string, options?: ErrorOptions) => Effect.fail(
    new SearchArtifactBytesError(fault, `Catalog search ${scope}.${kind} ${reason}`, bytes.byteLength, options),
  );
  if (!Object.hasOwn(scopes, scope)) return yield* fail('not-listed', 'is not in its manifest');
  const limit = CATALOG_SEARCH_LIMITS.artifactBytes[kind];
  if (bytes.byteLength > limit) return yield* fail('over-budget', `exceeds its ${limit} byte budget`);
  const resource = yield* readSearchResourceBytes(bytes, limit);
  return resource.sha256 === scopes[scope]!.artifacts[kind].sha256
    ? resource
    : yield* fail('mismatched', 'bytes do not hash to the SHA-256 of its manifest');
});

export const decodeCatalogSearchArtifactResource = Effect.fn('search.decode-artifact-resource')(function* (
  version: string,
  scope: string,
  kind: CatalogSearchArtifactKind,
  input: unknown,
  manifest: CatalogSearchManifest,
  policy: SearchArtifactPolicy,
): Effect.fn.Return<CatalogSearchArtifactResource, unknown> {
  if (!(input instanceof Uint8Array)) return yield* Effect.fail(new TypeError(NOT_BYTES));
  const rawResource = yield* verifyCatalogSearchArtifactBytes(scope, kind, input, manifest);

  const rawValue = yield* decodeSearchJson(rawResource);
  if (kind === 'legacy') {
    const decoded = policy.documents.safeDecode(rawValue);
    if (
      !decoded.success
      || decoded.data.data.sourceVersion !== version
      || decoded.data.data.scope !== (policy.documentScope?.(scope) ?? scope)
      || decoded.data.data.documentSetHash
        !== manifest.data.scopes[scope]!.documentSetHash
    ) {
      return yield* Effect.fail(resourceFailure(`Invalid Catalog search ${scope}.legacy payload for ${version}`, rawResource.bytes.byteLength, {
        cause: decoded.success ? undefined : decoded.error,
      }));
    }
    return Object.freeze({ ...rawResource, kind, value: decoded.data });
  }
  const decoded = catalogSearchOramaSnapshotSchema.safeParse(rawValue);
  if (!decoded.success) {
    return yield* Effect.fail(resourceFailure(`Invalid Catalog search ${scope}.orama payload for ${version}`, rawResource.bytes.byteLength, { cause: decoded.error }));
  }
  return Object.freeze({ ...rawResource, kind, value: rawValue });
});
